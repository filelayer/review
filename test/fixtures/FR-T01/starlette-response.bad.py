import boto3
from fastapi import FastAPI
from fastapi.responses import FileResponse, Response

app = FastAPI()
s3 = boto3.client("s3")


@app.get("/files/{name}")
def get_file(name: str):
    return FileResponse(f"uploads/{name}")


@app.get("/objects/{key}")
def get_object(key: str):
    obj = s3.get_object(Bucket="uploads", Key=key)
    return Response(content=obj["Body"].read(), media_type=obj["ContentType"])
