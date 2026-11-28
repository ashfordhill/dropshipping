# Scenario: lost-parcel

**The parcel is lost in transit**

The vendor ships with tracking, but no delivery is ever confirmed. After 60 days the workflow opens an operator task to chase the carrier. The order stays shipped, because a refund after shipping is an operator decision.

## What the shopper bought

- 1 x SIM-A

Order SIM-1006 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1006-SIM-A, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.5 | vendor | Parcel shipped with Demo Post, tracking DP500600700 |
| Day 1.5 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.5 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1006 has shipped" |
| Day 61.5 | system (order-workflow) | Operator task opened: No delivery confirmation for SIM-1006 after 60 days |

## Customer emails

1. Your Sunny Demo Co. order SIM-1006 has shipped

## Result

- Final status: **shipped**
- SIM-A: Demo Vendor (primary), shipped, Demo Post DP500600700
- Operator task (open): No delivery confirmation for SIM-1006 after 60 days
