from fastapi import FastAPI, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/files/{name}")
def get_file(name: str):
    return FileResponse(f"uploads/{name}", filename=name)


@app.get("/thumb/{name}")
def thumb(name: str):
    return FileResponse(f"uploads/thumbs/{name}.png", media_type="image/png")


@app.post("/upload")
async def upload(file: UploadFile):
    return {"name": file.filename}
