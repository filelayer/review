// ACL: 'public-read' was removed on purpose
await s3.send(new PutObjectCommand({ Bucket: 'uploads', Key: key, Body: body, ACL: 'private' }));
