# Scenario: late-then-cancelled

**The order ships late and the customer cancels**

The vendor confirms the order but does not ship by the ship-by date. The customer is sent a delay notice with a new date no more than 30 days out and a one-click cancel link. They use it, the order is refunded, and the refund email is sent.

## What the shopper bought

- 1 x SIM-A

Order SIM-1008 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1008-SIM-A, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 2.0 | system (order-workflow) | Status vendorConfirmed -> late: The ship-by date passed without a shipment |
| Day 2.0 | system (order-workflow) | Delay notice 1: new ship date Jan 23, 2026, silence counts as consent |
| Day 2.0 | system (order-workflow) | Email to customer: "Delay on your Sunny Demo Co. order SIM-1008" |
| Day 3.0 | customer | Refund issued: $14.99 (customer cancelled) |
| Day 3.0 | customer | Status late -> refunded |
| Day 3.0 | system (order-workflow) | Operator task opened: Cancel the vendor order for refunded SIM-1008 |
| Day 3.0 | system (order-workflow) | Email to customer: "Refund for your Sunny Demo Co. order SIM-1008" |

## Customer emails

1. Delay on your Sunny Demo Co. order SIM-1008
2. Refund for your Sunny Demo Co. order SIM-1008

## Result

- Final status: **refunded**
- SIM-A: Demo Vendor (primary), cancelled
- Operator task (open): Cancel the vendor order for refunded SIM-1008
