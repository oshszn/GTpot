const { createServer } = require("../server");

function createVercelHandler(createAppServer = () => createServer({ serverless:true })) {
  let server;
  return (req, res) => {
    if (!server) server = createAppServer();
    return server.emit("request", req, res);
  };
}

module.exports = createVercelHandler();
module.exports.createVercelHandler = createVercelHandler;
