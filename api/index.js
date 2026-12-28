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
    const requestUrl = new URL(req.url, "http://localhost");
    const routedPath = requestUrl.searchParams.get("__gtpot_route");
    if (requestUrl.pathname === "/api/index" && routedPath) {
      requestUrl.pathname = `/api/${routedPath.replace(/^\/+/, "")}`;
      requestUrl.searchParams.delete("__gtpot_route");
      req.url = `${requestUrl.pathname}${requestUrl.search}`;
    }
    return server.emit("request", req, res);
  };
}

module.exports = createVercelHandler();
module.exports.createVercelHandler = createVercelHandler;
