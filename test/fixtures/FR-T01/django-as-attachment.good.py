from django.http import FileResponse

from .models import Document


def download(request, pk):
    doc = Document.objects.get(pk=pk, owner=request.user)
    return FileResponse(doc.file.open("rb"), as_attachment=True, filename=doc.name)
