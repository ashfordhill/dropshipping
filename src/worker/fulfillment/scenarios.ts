import customsHold from "../../../fixtures/scenarios/customs-hold.yaml?raw";
import happyPath from "../../../fixtures/scenarios/happy-path.yaml?raw";
import lateThenCancelled from "../../../fixtures/scenarios/late-then-cancelled.yaml?raw";
import lostParcel from "../../../fixtures/scenarios/lost-parcel.yaml?raw";
import outOfStock from "../../../fixtures/scenarios/out-of-stock.yaml?raw";
import partialShipment from "../../../fixtures/scenarios/partial-shipment.yaml?raw";
import priceIncrease from "../../../fixtures/scenarios/price-increase.yaml?raw";
import vendorSilent from "../../../fixtures/scenarios/vendor-silent.yaml?raw";
import { parseScenario, type Scenario } from "../../shared/orders/scenario.ts";

// OF-08: the scenario files, parsed once. A test checks that every file in fixtures/scenarios is listed here.
const SOURCES = [happyPath, outOfStock, priceIncrease, vendorSilent, partialShipment, lostParcel, customsHold, lateThenCancelled];

export const SCENARIOS: readonly Scenario[] = SOURCES.map((text) => parseScenario(text));

export function scenarioByName(name: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.name === name);
}
