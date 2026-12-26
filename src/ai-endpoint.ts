import type { AIProvider } from "./model";

export function isPrivateIPv4(hostname: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return false;
  const octets = hostname.split(".").map(Number);
  if (octets.some((octet) => octet > 255)) return false;
  return (
    octets[0] === 10 ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
  );
}

export function validateEndpoint(p: AIProvider) {
  const u = new URL(p.endpoint);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw new Error(
      "Use an HTTP endpoint without credentials, query parameters or fragments.",
    );
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  const privateNetwork = isPrivateIPv4(u.hostname);
  if (p.adapter === "gateway" && !loopback)
    throw new Error("Credential gateways must run on this device.");
  if (p.adapter === "gateway" && p.locality !== "external")
    throw new Error("A credential gateway forwards requests to an external model.");
  if (p.locality === "device" && !loopback)
    throw new Error("Device-only models need a loopback endpoint.");
  if (p.locality === "network" && !(privateNetwork || loopback))
    throw new Error("Local-network endpoints must use a private IP address.");
  if (p.locality === "external" && p.adapter !== "gateway")
    throw new Error("External models must use the local credential gateway.");
  return u;
}

export function isLoopbackEndpoint(endpoint: string) {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(endpoint).hostname,
    );
  } catch {
    return false;
  }
}
