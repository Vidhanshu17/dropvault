from django.urls import path

from apps.transfers import views

urlpatterns = [
    path("uploads/initiate/", views.InitiateUploadView.as_view(), name="upload-initiate"),
    path("uploads/<uuid:asset_id>/complete/", views.CompleteUploadView.as_view(), name="upload-complete"),
    path("shares/<str:token>/", views.ShareDetailView.as_view(), name="share-detail"),
    path("shares/<str:token>/download/", views.ClaimDownloadView.as_view(), name="share-download"),
    path("shares/<str:token>/audit/", views.ShareAuditView.as_view(), name="share-audit"),
]