import type { DescribePreview } from '../contract.ts';

export const describePreview: DescribePreview = ({ inputs }) => {
  const { orientation, width, height } = inputs.resize;
  return { description: `${orientation} preview (${width} × ${height})` };
};
