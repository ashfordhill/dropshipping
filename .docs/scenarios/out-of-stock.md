# Scenario: out-of-stock

**The first vendor is out of stock**

The primary vendor rejects the order as out of stock. The router falls back to the second vendor offer, which places, ships and delivers it.

## What the shopper bought

- 1 x SIM-A

Order SIM-1002 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Demo Vendor (primary) rejected SIM-A: out of stock (Sold out until next month) |
| Day 0.0 | vendor (sim-fallback) | Placed SIM-A with Demo Vendor (fallback) (fallback offer), vendor ref MOCK-SIM-1002-SIM-A, cost $7.20 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.5 | vendor | Parcel shipped with Demo Post, tracking DP200300400 |
| Day 1.5 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.5 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1002 has shipped" |
| Day 10.0 | vendor | Status shipped -> delivered: Delivered |
| Day 10.0 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1002 was delivered" |

## Customer emails

1. Your Sunny Demo Co. order SIM-1002 has shipped
2. Your Sunny Demo Co. order SIM-1002 was delivered

## Result

- Final status: **delivered**
- SIM-A: Demo Vendor (fallback), delivered, Demo Post DP200300400
- Operator tasks: none
