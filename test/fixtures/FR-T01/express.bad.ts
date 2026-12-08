app.get('/files/:id', async (req, res) => {
  const f = await File.findOne({ _id: req.params.id, owner: req.user.id });
  const stream = fs.createReadStream(f.path);
  res.setHeader('Content-Type', f.mimetype);
  stream.pipe(res);
});
