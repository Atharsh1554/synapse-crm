const { getVercelApp } = require('../backend/dist/vercel.js');

module.exports = async function handler(req, res) {
  const app = await getVercelApp();
  return app(req, res);
};
