from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404

from .models import Document


def download(request, pk):
    doc = get_object_or_404(Document, pk=pk, owner=request.user)
    return FileResponse(doc.file.open("rb"))


def preview(request, pk):
    doc = get_object_or_404(Document, pk=pk, owner=request.user)
    return HttpResponse(doc.file.read(), content_type=doc.content_type)
