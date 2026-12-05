import type { IssueReceipt } from '../contract.ts';

export const issueReceipt: IssueReceipt = ({ inputs }) => ({
  receipt: `accepted:${inputs.uploadId}`,
});
