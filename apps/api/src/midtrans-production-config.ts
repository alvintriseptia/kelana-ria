import { isId, isObject } from "./http.js";
import { parseMidtransIdrAmount, productionServerKeyPattern } from "./midtrans-adapter.js";

export type ApprovedMidtransProduct = { packId: string; version: number; priceIdr: number };
export type ProductionOrderPolicy = {
  merchantReference: string;
  sellerAccountId: string;
  products: readonly ApprovedMidtransProduct[];
};

type ProductionMidtransConfig = ProductionOrderPolicy & {
  serverKey: string;
  enabledPayments: string[];
};

const settings = [
  "MIDTRANS_PRODUCTION_ENABLED", "MIDTRANS_PRODUCTION_SERVER_KEY", "MIDTRANS_PRODUCTION_MERCHANT_REFERENCE",
  "MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID", "MIDTRANS_PRODUCTION_PAYMENT_METHODS", "MIDTRANS_PRODUCTION_PRODUCTS",
] as const;

function invalid(key: typeof settings[number]): never {
  throw new Error("Invalid runtime configuration: " + key);
}

export function readProductionMidtransConfig(env: NodeJS.ProcessEnv, runtime: string): ProductionMidtransConfig | undefined {
  const enabled = env.MIDTRANS_PRODUCTION_ENABLED?.trim().toLowerCase();
  if (enabled && !["0", "1", "true", "false"].includes(enabled)) invalid("MIDTRANS_PRODUCTION_ENABLED");
  const active = enabled === "1" || enabled === "true";
  if (runtime !== "public") {
    const present = settings.find(key => env[key]?.trim() && (key !== "MIDTRANS_PRODUCTION_ENABLED" || active));
    if (present) invalid(present);
    const scoped = settings.find(key => env["KELANA_STAGING_" + key]?.trim());
    if (scoped) invalid(scoped);
    return undefined;
  }
  if (!active) return undefined;
  const serverKey = env.MIDTRANS_PRODUCTION_SERVER_KEY?.trim() ?? "";
  if (!productionServerKeyPattern.test(serverKey)) invalid("MIDTRANS_PRODUCTION_SERVER_KEY");
  const merchantReference = env.MIDTRANS_PRODUCTION_MERCHANT_REFERENCE?.trim();
  if (!isId(merchantReference)) invalid("MIDTRANS_PRODUCTION_MERCHANT_REFERENCE");
  const sellerAccountId = env.MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID?.trim();
  if (!sellerAccountId || !/^usr_[a-f0-9]{24}$/.test(sellerAccountId)) invalid("MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID");
  const enabledPayments = [...new Set(env.MIDTRANS_PRODUCTION_PAYMENT_METHODS?.split(",").map(method => method.trim()))];
  if (!enabledPayments.length || !enabledPayments.every(method => /^[a-z][a-z0-9_]{1,31}$/.test(method))) {
    invalid("MIDTRANS_PRODUCTION_PAYMENT_METHODS");
  }

  let products: unknown;
  try {
    products = JSON.parse(env.MIDTRANS_PRODUCTION_PRODUCTS ?? "[]");
  } catch {
    invalid("MIDTRANS_PRODUCTION_PRODUCTS");
  }
  if (!Array.isArray(products) || !products.length || products.length > 100) invalid("MIDTRANS_PRODUCTION_PRODUCTS");
  const exactProducts = products.map((product): ApprovedMidtransProduct => {
    if (!isObject(product) || !isId(product.packId) || typeof product.version !== "number" ||
        !Number.isSafeInteger(product.version) || product.version < 1 || typeof product.priceIdr !== "number" ||
        parseMidtransIdrAmount(product.priceIdr) === undefined) invalid("MIDTRANS_PRODUCTION_PRODUCTS");
    return { packId: product.packId, version: product.version, priceIdr: product.priceIdr };
  });
  if (new Set(exactProducts.map(({ packId, version }) => JSON.stringify([packId, version]))).size !== exactProducts.length) {
    invalid("MIDTRANS_PRODUCTION_PRODUCTS");
  }
  return { serverKey, merchantReference, sellerAccountId, enabledPayments, products: exactProducts };
}
