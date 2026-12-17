import express from 'express';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { db } from './db.js';
import { requireUser } from './auth.js';

const app = express();
const s3 = new S3Client({});

app.get('/api/files', requireUser, async (req, res) => {
  const files = await db.file.findMany({ where: { ownerId: req.user.id } });
  res.json(files);
});

app.get('/api/files/:id/download', requireUser, async (req, res) => {
  const file = await db.file.findUnique({ where: { id: Number(req.params.id) } });
  if (!file) return res.sendStatus(404);
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.BUCKET, Key: file.key }), { expiresIn: 300 });
  res.redirect(url);
});

app.listen(3000);
