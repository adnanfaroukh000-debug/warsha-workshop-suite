import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage, type Output } from "ai";

import {
  createLovableAiGatewayRunIdFetch,
  getLovableAiGatewayRunId,
  withLovableAiGatewayRunIdHeader,
} from "./run-id.server.ts";

export function createResponsesCall(
  request: Request,
  config: { baseURL: string; apiKey: string; model: string },
  messages: ModelMessage[],
  instructions?: string,
  options?: { output: Output.Output; maxOutputTokens: number },
) {
  const runIdFetch = createLovableAiGatewayRunIdFetch(
    getLovableAiGatewayRunId(request),
  );
  let upstreamResponse: Response | undefined;
  let upstreamError: unknown;
  let resolveHeaders: () => void = () => {};
  const headersReady = new Promise<void>((resolve) => {
    resolveHeaders = resolve;
  });
  const provider = createOpenAI({
    baseURL: `${config.baseURL.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1`,
    apiKey: config.apiKey,
    // Direct OpenAI API: bearer auth only; no Lovable gateway headers.
    headers: {},
    fetch: async (input, init) => {
      try {
        const response = await runIdFetch.fetch(input, init);
        upstreamResponse = response.ok ? response : response.clone();
        return response;
      } catch (e) {
        upstreamError = e;
        throw e;
      } finally {
        resolveHeaders();
      }
    },
  });
  const reasoning = config.model !== "openai/chat-latest";
  const result = streamText({
    model: provider.responses(config.model),
    // AI SDK 6 lacks `instructions`: rename this key to `system` there.
    ...(instructions ? { instructions } : {}),
    messages,
    ...options,
    maxRetries: 0,
    onError: () => {},
    abortSignal: request.signal,
    providerOptions: {
      openai: {
        store: false,
        ...(reasoning
          ? {
              forceReasoning: true,
              reasoningEffort: "medium",
              reasoningSummary: "auto",
              include: ["reasoning.encrypted_content"],
            }
          : {}),
      },
    },
  });
  return {
    result,
    headersReady,
    getUpstreamResponse: () => upstreamResponse,
    getUpstreamError: () => upstreamError,
    getRunId: runIdFetch.getRunId,
    response: () =>
      withLovableAiGatewayRunIdHeader(
        result.toUIMessageStreamResponse({ sendReasoning: true }),
        runIdFetch,
      ),
  };
}
