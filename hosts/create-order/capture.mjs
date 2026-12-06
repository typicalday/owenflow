const selectedArtifacts = [
  { name: 'order.request', fields: ['quantity', 'destination', 'service'] },
  { name: 'order.receipt', fields: ['accepted', 'reason', 'totalCents'] },
];

export function capturePolicy(mode = 'metadata') {
  switch (mode) {
    case 'metadata': return { mode };
    case 'selected': return { mode, artifacts: selectedArtifacts, maxBytes: 1024 };
    case 'local-debug': return {
      mode,
      maxBytes: 4096,
      artifacts: [
        ...selectedArtifacts,
        { name: 'order.items', fields: ['quantity'] },
        { name: 'order.purchase-limit', fields: ['maxTotalCents'] },
        { name: 'catalog.offer', fields: ['unitPriceCents'] },
        { name: 'delivery.shipping', fields: ['destination', 'service'] },
        { name: 'delivery.base-rate' },
        { name: 'order.delivery', fields: ['quoted', 'cents'] },
        { name: 'order.delivery-budget', fields: ['baseRateWithinLimit'] },
        { name: 'order.merchandise' },
        { name: 'order.total', fields: ['quoted', 'cents'] },
      ],
    };
    default: throw new Error('OWENFLOW_CAPTURE must be metadata, selected, or local-debug.');
  }
}
