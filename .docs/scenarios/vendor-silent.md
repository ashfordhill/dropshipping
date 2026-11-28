# Scenario: vendor-silent

**The vendor goes silent**

The vendor takes the order but never confirms it. After a day the workflow opens an operator task and the order needs attention. Nobody answers before the ship-by date, so the order is cancelled and refunded and the customer is told.

## What the shopper bought

- 1 x SIM-A

Order SIM-1004 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1004-SIM-A, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 1.0 | system (order-workflow) | Status awaitingVendor -> needsAttention: The vendor has not confirmed in time |
| Day 1.0 | system (order-workflow) | Operator task opened: The vendor has not confirmed SIM-1004 |
| Day 2.0 | system (order-workflow) | No operator answer before the ship-by date |
| Day 2.0 | system (order-workflow) | Refund issued: $14.99 (could not fulfil) |
| Day 2.0 | system (order-workflow) | Status needsAttention -> refunded |
| Day 2.0 | system (order-workflow) | Operator task opened: Cancel the vendor order for refunded SIM-1004 |
| Day 2.0 | system (order-workflow) | Email to customer: "Refund for your Sunny Demo Co. order SIM-1004" |

## Customer emails

1. Refund for your Sunny Demo Co. order SIM-1004

## Result

- Final status: **refunded**
- SIM-A: Demo Vendor (primary), cancelled
- Operator task (open): The vendor has not confirmed SIM-1004
- Operator task (open): Cancel the vendor order for refunded SIM-1004
