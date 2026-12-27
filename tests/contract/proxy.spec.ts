import { once } from "node:events";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { createSourceHttp, sourceFetch } from "@/sources/http";

// #97: la Fuente bloquea la IP del servidor, así que sus peticiones salen por un proxy.
test("las peticiones a la Fuente salen por SOURCE_PROXY_URL", async () => {
  const proxy = createServer((_request, response) => response.end("por el proxy"));
  const tunnels: string[] = [];
  // El túnel se conecta de vuelta a este mismo servidor, que contesta como si fuera la Fuente.
  proxy.on("connect", (request, client) => {
    tunnels.push(request.url ?? "");
    const self = connect((proxy.address() as AddressInfo).port, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      client.pipe(self).pipe(client);
    });
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  process.env.SOURCE_PROXY_URL = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;

  try {
    // `.invalid` no resuelve: solo se llega si la petición pasa por el proxy.
    const response = await sourceFetch("http://fuente.invalid/serie", createSourceHttp("trampa.invalid", 1));
    expect(await response.text()).toBe("por el proxy");
    expect(tunnels).toEqual(["fuente.invalid:80"]);
  } finally {
    delete process.env.SOURCE_PROXY_URL;
    proxy.closeAllConnections();
    proxy.close();
  }
});
