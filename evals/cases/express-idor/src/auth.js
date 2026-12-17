export async function requireUser(req, res, next) {
  const user = await sessionUser(req.cookies?.sid);
  if (!user) return res.sendStatus(401);
  req.user = user;
  next();
}
