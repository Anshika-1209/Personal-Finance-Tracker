module.exports = function cronAuth(req, res, next) {
  const secret = req.headers["x-cron-secret"] || req.query.secret;
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ message: "Unauthorized scheduled job request" });
  }
  next();
};
