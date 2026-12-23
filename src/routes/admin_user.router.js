const admin_user = require('#src/handlers/admin_user.handler');
const auth = require('#src/handlers/auth.handler');
const admin_hook = require('#src/helpers/admin_hook');

/**
*
* @param {import('fastify').FastifyInstance} fastify
* @param {any} opts
* @param {*} done
*/
function admin_user_router(fastify, opts, done) {

fastify.addHook('onRequest', admin_hook)

fastify.get('/', async (req, rep) => {
const res = await admin_user.get(req);
if(res.error){
rep.code(500).send(res)
} else {
rep.send(res)
}
})

fastify.get('/activity', async (req, rep) => {
const res = await admin_user.get_activity(req);
if(res.error){
rep.code(500).send(res)
} else {
rep.send(res)
}
})

fastify.post('/', async (req, rep) => {
const res = await admin_user.create(req);
if(res.error){
rep.code(500).send(res)
} else {
rep.send(res)
}
})

// Was only checking res.error here, so a bad username/password (which
// authLogin reports as { message: '...' }, not { error }) fell into the
// "else" branch and got sent back as a 200 with no `data` key. The admin
// frontend reads res.token straight off the parsed response, so that
// shape change showed up to the user as a raw "Cannot read properties of
// undefined (reading 'token')" instead of a real "wrong password" message.
fastify.post('/login', async (req, rep) => {
const res = await auth.authLogin(req);
if(res.error){
rep.code(500).send(res)
} else if (!res.data) {
rep.code(401).send(res)
} else {
rep.send(res)
}
})

fastify.put('/', async (req, rep) => {
const res = await admin_user.update(req);
if(res.error){
rep.code(500).send(res)
} else {
rep.send(res)
}
})

fastify.delete('/', async (req, rep) => {
const res = await admin_user.delete(req);
if(res.error){
rep.code(500).send(res)
} else {
rep.send(res)
}
})

done()
}

module.exports = admin_user_router;
