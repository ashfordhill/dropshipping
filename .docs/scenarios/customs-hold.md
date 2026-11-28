# Scenario: customs-hold

**The parcel waits at customs**

The vendor ships on time but the parcel is held at customs, so it is delivered 41 days later. That is inside the 60-day delivery window, so no task is opened and the customer sees the carrier's note on the status page.

## What the shopper bought

- 1 x SIM-A

Order SIM-1007 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1007-SIM-A, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.5 | vendor | Parcel shipped with Demo Post, tracking DP600700800 (Held at customs for inspection) |
| Day 1.5 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.5 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1007 has shipped" |
| Day 43.0 | vendor | Status shipped -> delivered: Delivered |
| Day 43.0 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1007 was delivered" |

## Customer emails

1. Your Sunny Demo Co. order SIM-1007 has shipped
2. Your Sunny Demo Co. order SIM-1007 was delivered

## Result

- Final status: **delivered**
- SIM-A: Demo Vendor (primary), delivered, Demo Post DP600700800
- Operator tasks: none
