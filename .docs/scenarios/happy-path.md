# Scenario: happy-path

**Everything goes to plan**

The vendor accepts the order, confirms it within a day, ships it within the ship-by date, and the parcel is delivered.

## What the shopper bought

- 1 x SIM-A

Order SIM-1001 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1001-SIM-A, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.5 | vendor | Parcel shipped with Demo Post, tracking DP100200300 |
| Day 1.5 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.5 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1001 has shipped" |
| Day 9.0 | vendor | Status shipped -> delivered: Delivered |
| Day 9.0 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1001 was delivered" |

## Customer emails

1. Your Sunny Demo Co. order SIM-1001 has shipped
2. Your Sunny Demo Co. order SIM-1001 was delivered

## Result

- Final status: **delivered**
- SIM-A: Demo Vendor (primary), delivered, Demo Post DP100200300
- Operator tasks: none
