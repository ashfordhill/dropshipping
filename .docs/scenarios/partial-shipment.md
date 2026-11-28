# Scenario: partial-shipment

**Two lines ship in two parcels**

The order has two lines. The vendor ships the first in one parcel and the second in another, so the customer gets two shipping emails and two tracking numbers. The order counts as shipped once both parcels are on their way.

## What the shopper bought

- 1 x SIM-A
- 1 x SIM-B

Order SIM-1005 is placed on 2026-01-05. Days below count from then.

## Timeline

| When | Who | What |
| --- | --- | --- |
| Day 0.0 | system (order-workflow) | Deadlines set: ship by Jan 7, 2026 (promised Jan 9, 2026) |
| Day 0.0 | system (order-workflow) | Status paid -> placing: Routing the order to vendors |
| Day 0.0 | vendor (sim-primary) | Placed SIM-A with Demo Vendor (primary), vendor ref MOCK-SIM-1005-SIM-A, cost $6.40 |
| Day 0.0 | vendor (sim-primary) | Placed SIM-B with Demo Vendor (primary), vendor ref MOCK-SIM-1005-SIM-B, cost $6.40 |
| Day 0.0 | system (order-workflow) | Status placing -> awaitingVendor: Placed with the vendor |
| Day 0.5 | vendor | Status awaitingVendor -> vendorConfirmed: The vendor confirmed the order |
| Day 1.5 | vendor | Parcel shipped with Demo Post, tracking DP400500600 |
| Day 1.5 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1005 has shipped" |
| Day 1.9 | vendor | Parcel shipped with Demo Express, tracking DX400500601 (Second parcel left a different warehouse) |
| Day 1.9 | vendor | Status vendorConfirmed -> shipped: Every line has shipped with tracking |
| Day 1.9 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1005 has shipped" |
| Day 11.0 | vendor | Status shipped -> delivered: Delivered |
| Day 11.0 | system (order-workflow) | Email to customer: "Your Sunny Demo Co. order SIM-1005 was delivered" |

## Customer emails

1. Your Sunny Demo Co. order SIM-1005 has shipped
2. Your Sunny Demo Co. order SIM-1005 has shipped
3. Your Sunny Demo Co. order SIM-1005 was delivered

## Result

- Final status: **delivered**
- SIM-A: Demo Vendor (primary), delivered, Demo Post DP400500600
- SIM-B: Demo Vendor (primary), delivered, Demo Express DX400500601
- Operator tasks: none
