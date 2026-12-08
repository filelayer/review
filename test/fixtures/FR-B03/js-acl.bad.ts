await s3.send(new PutObjectCommand({ Bucket: 'uploads', Key: `users/${userId}/${name}`, Body: body, ACL: 'public-read' }));
