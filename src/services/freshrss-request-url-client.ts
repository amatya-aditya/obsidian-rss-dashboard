import {
  requestUrl,
  type RequestUrlParam,
  type RequestUrlResponse,
} from "obsidian";
import type {
  FreshRssHttpClient,
  FreshRssHttpRequest,
} from "./freshrss-connection-service";

export class FreshRssRequestCancelledError extends Error {
  constructor() {
    super("FreshRSS request was cancelled.");
    this.name = "FreshRssRequestCancelledError";
  }
}

type RequestUrlInvoker = (
  request: RequestUrlParam,
) => Promise<Pick<RequestUrlResponse, "status" | "text">>;

async function requestWithSignal(
  invokeRequestUrl: RequestUrlInvoker,
  request: RequestUrlParam,
  signal?: AbortSignal,
): Promise<Pick<RequestUrlResponse, "status" | "text">> {
  if (!signal) return invokeRequestUrl(request);
  if (signal.aborted) throw new FreshRssRequestCancelledError();

  let abortHandler: (() => void) | null = null;
  const aborted = new Promise<never>((_resolve, reject) => {
    abortHandler = () => reject(new FreshRssRequestCancelledError());
    signal.addEventListener("abort", abortHandler, { once: true });
  });
  try {
    return await Promise.race([invokeRequestUrl(request), aborted]);
  } finally {
    if (abortHandler) signal.removeEventListener("abort", abortHandler);
  }
}

export function createFreshRssHttpClient(
  invokeRequestUrl: RequestUrlInvoker = requestUrl,
): FreshRssHttpClient {
  return {
    async request(request: FreshRssHttpRequest) {
      const { signal, ...requestUrlParams } = request;
      const response = await requestWithSignal(
        invokeRequestUrl,
        { ...requestUrlParams, throw: false },
        signal,
      );
      return { status: response.status, text: response.text };
    },
  };
}
