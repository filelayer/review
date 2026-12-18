from django.http import FileResponse, HttpResponse

from .models import Invoice


def invoice_pdf(request, pk):
    inv = Invoice.objects.get(pk=pk, customer=request.user)
    return FileResponse(inv.file.open("rb"), content_type="application/pdf")


def invoice_csv(request, pk):
    inv = Invoice.objects.get(pk=pk, customer=request.user)
    return HttpResponse(inv.file.read(), content_type="text/csv")
