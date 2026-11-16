import type { IncomingMessage, ServerResponse } from "node:http";
import { appPromise } from "../server";

export const config = {
  maxDuration: 60,
};

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const app = await appPromise;
  app(req as any, res as any);
}
