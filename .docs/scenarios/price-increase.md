# Scenario: price-increase

**The vendor raises its price**

The only vendor rejects the order because its price changed. With no fallback, the order needs attention and an operator task is opened. The operator approves a retry, the vendor accepts at the new price, and the order ships and is delivered.

## What the shopper bought

- 1 x SIM-A

Order SIM-1003 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Demo Vendor (primary) rejected SIM-A: price changed (Price rose from 6.40 to 8.90) |
| Day 0.0 | system (order-workflow) | Status placing -> needsAttention: A line could not be placed |
| Day 0.0 | system (order-workflow) | Operator task opened: Demo Vendor (primary) rejected Orbit spinner: price changed |
| Day 0.5 | operator | Operator answered: retry |
| Day 0.5 | system (order-workflow) | Status needsAttention -> placing: Placing the order again |
| Day 0.5 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1003-SIM-A, cost $8.90 |
| Day 0.5 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 1.0 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.8 | vendor | Parcel shipped with Demo Post, tracking DP300400500 |
| Day 1.8 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.8 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1003 has shipped" |
| Day 8.0 | vendor | Status shipped -> delivered: Delivered |
| Day 8.0 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1003 was delivered" |

## Customer emails

1. Your Sunny Demo Co. order SIM-1003 has shipped
2. Your Sunny Demo Co. order SIM-1003 was delivered

## Result

- Final status: **delivered**
- SIM-A: Demo Vendor (primary), delivered, Demo Post DP300400500
- Operator task (done): Demo Vendor (primary) rejected Orbit spinner: price changed
