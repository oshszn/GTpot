const { createServer } = require("../server");

function createVercelHandler(createAppServer = async () => {
  const stellarSdkModule = await import("@stellar/stellar-sdk");
  return createServer({
    serverless:true,
    stellarSdk:stellarSdkModule.default || stellarSdkModule
  });
}) {
  let server;
  return async (req, res) => {
    if (!server) server = await createAppServer();
    return server.emit("request", req, res);
  };
}

module.exports = createVercelHandler();
module.exports.createVercelHandler = createVercelHandler;
