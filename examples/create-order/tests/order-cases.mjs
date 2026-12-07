export const order = {
  orderId: 'private-order-0001', sku: 'sample-notebook', quantity: 2,
  destination: 'metro', service: 'standard', maxTotalCents: 1100,
};

export const receipt = { accepted: true, orderId: order.orderId, warehouse: 'central', totalCents: 1100 };

export const orderCases = [
  { body: JSON.stringify(order), status: 201, result: receipt },
  {
    body: JSON.stringify({ ...order, service: 'express' }),
    status: 409,
    result: { accepted: false, reason: 'price-limit' },
  },
  {
    body: JSON.stringify({ ...order, quantity: 9 }),
    status: 409,
    result: { accepted: false, reason: 'item-unavailable' },
  },
  {
    body: JSON.stringify({ ...order, quantity: 6, destination: 'regional', service: 'express', maxTotalCents: 5000 }),
    status: 409,
    result: { accepted: false, reason: 'delivery-unavailable' },
  },
  {
    body: JSON.stringify({ ...order, service: 'private-invalid-service' }),
    status: 400,
    result: { error: 'Invalid order request.' },
    phase: 'input',
  },
  {
    body: '{"orderId":"private-malformed-order"',
    status: 400,
    result: { error: 'Expected a JSON order request.' },
    phase: 'decode',
  },
  {
    body: ' '.repeat(16 * 1024 + 1),
    status: 413,
    result: { error: 'Order request exceeds 16 KiB.' },
    phase: 'decode',
  },
];
