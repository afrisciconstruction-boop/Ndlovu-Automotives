import CryptoJS from "npm:crypto-js@4.2.0";

export function payfastSignature(fields: Record<string, string>, passphrase: string): string {
  const encodedFields = Object.keys(fields)
    .filter((key) => key !== "signature" && fields[key] !== "")
    .sort()
    .map((key) => `${key}=${encodeURIComponent(fields[key].trim()).replace(/%20/g, "+")}`)
    .join("&");
  const encodedPassphrase = `passphrase=${encodeURIComponent(passphrase.trim()).replace(/%20/g, "+")}`;
  return CryptoJS.MD5(`${encodedFields}&${encodedPassphrase}`).toString();
}

export function secureEquals(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function requiredHttpsUrl(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is not configured.`);
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error(`${name} must use https.`);
  return url.href;
}
