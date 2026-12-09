import type { IncomingMessage, ServerResponse } from "node:http";

const allowedMethods = new Set(["GET", "POST", "PATCH"]);

export default async function handler(
  request: IncomingMessage & { body?: unknown },
  response: ServerResponse,
): Promise<void> {
  const method = request.method ?? "GET";
  if (!allowedMethods.has(method)) {
    response.setHeader("Allow", "GET, POST, PATCH");
    sendJson(response, 405, { message: "Método no permitido." });
    return;
  }

  const backendApiUrl = process.env.BACKEND_API_URL;
  if (!backendApiUrl) {
    sendJson(response, 503, {
      message: "La API todavía no está configurada en Vercel.",
    });
    return;
  }

  let backendOrigin: URL;
  try {
    backendOrigin = new URL(backendApiUrl);
  } catch {
    sendJson(response, 500, {
      message: "BACKEND_API_URL debe ser una URL válida.",
    });
    return;
  }

  if (backendOrigin.protocol !== "https:") {
    sendJson(response, 500, {
      message: "BACKEND_API_URL debe usar HTTPS.",
    });
    return;
  }

  if (
    backendOrigin.pathname !== "/" ||
    backendOrigin.search ||
    backendOrigin.hash
  ) {
    sendJson(response, 500, {
      message: "BACKEND_API_URL debe contener solo el origen.",
    });
    return;
  }

  const incomingUrl = new URL(request.url ?? "/api/proxy", "http://vercel.local");
  const proxyPath = incomingUrl.searchParams.get("__autoserv_path");
  if (proxyPath === null) {
    sendJson(response, 400, {
      message: "La ruta de la API no está configurada.",
    });
    return;
  }

  const apiPath = proxyPath
    ? `/${proxyPath.split("/").map(encodeURIComponent).join("/")}`
    : "/";
  const upstreamUrl = new URL(backendOrigin.origin);
  upstreamUrl.pathname = apiPath;
  const query = new URLSearchParams(incomingUrl.searchParams);
  query.delete("__autoserv_path");
  query.delete("path");
  upstreamUrl.search = query.toString();
  const headers = new Headers();

  const contentType = request.headers["content-type"];
  if (typeof contentType === "string") {
    headers.set("Content-Type", contentType);
  }
  const cookie = request.headers.cookie;
  if (typeof cookie === "string") {
    headers.set("Cookie", cookie);
  }

  const init: RequestInit = {
    method,
    headers,
    cache: "no-store",
    redirect: "manual",
  };
  if (method !== "GET" && method !== "HEAD" && request.body !== undefined) {
    init.body =
      typeof request.body === "string"
        ? request.body
        : JSON.stringify(request.body);
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, init);
  } catch {
    sendJson(response, 502, {
      message: "No se pudo contactar con el servidor de AutoServ.",
    });
    return;
  }

  response.statusCode = upstream.status;
  response.setHeader("Cache-Control", "no-store");
  const upstreamContentType = upstream.headers.get("content-type");
  if (upstreamContentType) {
    response.setHeader("Content-Type", upstreamContentType);
  }
  const setCookie = upstream.headers.get("set-cookie");
  if (setCookie) {
    response.setHeader("Set-Cookie", setCookie);
  }

  if (upstream.status === 204) {
    response.end();
    return;
  }

  response.end(await upstream.text());
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: { message: string },
): void {
  response.statusCode = statusCode;
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
}
