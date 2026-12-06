import type { RecordingSink } from "../../recording/model.ts";
import { decodeInvocationRecord } from "../../recording/format.ts";

/** The subset of a Cloudflare R2 bucket binding that the sink uses. */
export interface RecordingBucket {
  put(key: string, value: string, options: {
    onlyIf: Headers;
    httpMetadata: { contentType: string; cacheControl: string };
  }): Promise<object | null>;
}

/** Store one finalized record per key. An existing invocation can never be replaced. */
export function r2RecordingSink(bucket: RecordingBucket): RecordingSink {
  return {
    async write(record) {
      const checked = decodeInvocationRecord(record);
      const key = `runs/${checked.invocationId}.json`;
      const saved = await bucket.put(key, JSON.stringify(checked), {
        onlyIf: new Headers({ "If-None-Match": "*" }),
        httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
      });
      if (saved === null) throw new Error(`A recording already exists for ${record.invocationId}`);
    },
  };
}
