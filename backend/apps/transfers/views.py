from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.transfers.models import FileAsset, ShareLink
from apps.transfers.serializers import (
    ClaimDownloadSerializer,
    DownloadEventSerializer,
    InitiateUploadSerializer,
    ShareMetadataSerializer,
)
from apps.transfers.services import sharing


def _get_client_ip(request) -> str:
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "unknown")


class InitiateUploadView(APIView):
    throttle_scope = "upload_initiate"

    @extend_schema(request=InitiateUploadSerializer)
    def post(self, request):
        serializer = InitiateUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = sharing.initiate_transfer(**serializer.validated_data)
        return Response(payload, status=status.HTTP_201_CREATED)


class CompleteUploadView(APIView):
    @extend_schema(responses={200: ShareMetadataSerializer})
    def post(self, request, asset_id):
        try:
            share = sharing.complete_transfer(str(asset_id))
        except sharing.ShareError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)
        return Response(ShareMetadataSerializer(share).data, status=status.HTTP_200_OK)


class ShareDetailView(APIView):
    @extend_schema(responses={200: ShareMetadataSerializer})
    def get(self, request, token):
        share = ShareLink.objects.select_related("asset").filter(token=token).first()
        if not share or share.asset.status == FileAsset.Status.PENDING:
            return Response(
                {"detail": "Share link not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if not share.is_available:
            return Response(
                {"detail": "This file link has expired or been burned."},
                status=status.HTTP_410_GONE,
            )
        return Response(ShareMetadataSerializer(share).data, status=status.HTTP_200_OK)

    def delete(self, request, token):
        manage_token = request.headers.get("X-Manage-Token", "")
        try:
            sharing.revoke_share(token, manage_token)
        except sharing.ShareError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)
        return Response({"detail": "File permanently burned."}, status=status.HTTP_200_OK)


class ClaimDownloadView(APIView):
    throttle_scope = "download_claim"

    @extend_schema(request=ClaimDownloadSerializer)
    def post(self, request, token):
        serializer = ClaimDownloadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = sharing.claim_download(
                token=token,
                password=serializer.validated_data.get("password"),
                client_ip=_get_client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        except sharing.ShareError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)
        return Response(result, status=status.HTTP_200_OK)


class ShareAuditView(APIView):
    def get(self, request, token):
        share = ShareLink.objects.select_related("asset").filter(token=token).first()
        if not share:
            return Response(
                {"detail": "Share link not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        manage_token = request.headers.get("X-Manage-Token", "")
        try:
            sharing.verify_manage_token(share, manage_token)
        except sharing.ShareError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)

        events = share.events.all()[:20]
        return Response(
            {
                "share": ShareMetadataSerializer(share).data,
                "is_available": share.is_available,
                "events": DownloadEventSerializer(events, many=True).data,
            },
            status=status.HTTP_200_OK,
        )