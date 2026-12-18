from fastapi import FastAPI, UploadFile
from fastapi.responses import FileResponse

app = FastAPI()


@app.get("/files/{name}")
def get_file(name: str):
    return FileResponse(f"uploads/{name}", content_disposition_type="attachment")


@app.post("/upload")
async def upload(file: UploadFile):
    return {"name": file.filename}
