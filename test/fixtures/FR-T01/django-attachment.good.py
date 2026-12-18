from django.conf import settings
from django.conf.urls.static import static
from django.http import FileResponse
from django.urls import path, re_path
from django.views.static import serve

from .models import Document


def download(request, pk):
    doc = Document.objects.get(pk=pk, owner=request.user)
    return FileResponse(doc.file.open("rb"), as_attachment=True, filename=doc.name)


def report(request):
    return FileResponse(Document.objects.first().file.open("rb"), content_type="application/pdf", as_attachment=True)


urlpatterns = [path("d/<int:pk>", download)] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

if settings.DEBUG:
    urlpatterns += [re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT})]
