from fastapi import FastAPI
from fastapi.responses import FileResponse

app = FastAPI()


@app.get("/download/{name}")
def download(name: str):
    return FileResponse(f"uploads/{name}", filename=name)


@app.get("/files/{name}")
def get_file(name: str):
    return FileResponse(f"uploads/{name}")
