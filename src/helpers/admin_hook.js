js
const token = require('#src/helpers/token');

// POST /login is this router's only unauthenticated route — it's what
// issues the admin JWT in the first place, so it can't also require one.
// This hook used to apply to every route in the plugin, /login included,
// which made it impossible to ever log in as an admin at all.
const PUBLIC_PATHS = ['/login'];

const admin_hook = async (req, rep) => {
  try {
    if (PUBLIC_PATHS.some(path => req.url.endsWith(path))) {
      return;
    }
    if(!token.verifyToken(req.headers.authorization, process.env.ADMIN_KEY)){
      rep.code(401).send({
        error: 'Unauthorized Admin Access'
      })
    } else {
      req.user = token.getTokenData(req.headers.authorization, process.env.ADMIN_KEY)
    }
  } catch (err) {
    console.error('admin_hook.error: ', err)
    rep.send(err)
  }
}

module.exports = admin_hook;
