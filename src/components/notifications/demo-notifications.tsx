import { NotificationPanel } from "./notification-panel";
import type { NotificationFeed } from "@/lib/price-notifications";
const feed: NotificationFeed = {
  company_id: "demo",
  user_id: "demo",
  cursor: 0,
  latest_observed_id: 2,
  unread_count: 2,
  items: [
    {
      id: 2,
      company_id: "demo",
      kind: "selling",
      entity_key: "1",
      material_name: null,
      previous_piastres: 75000,
      new_piastres: 76200,
      direction: "increase",
      created_at: "2026-11-15T12:00:00Z",
    },
    {
      id: 1,
      company_id: "demo",
      kind: "material",
      entity_key: "demo-wood",
      material_name: "خشب توضيحي",
      previous_piastres: 13000,
      new_piastres: 12550,
      direction: "decrease",
      created_at: "2026-11-15T11:00:00Z",
    },
  ],
};
export function DemoNotifications() {
  return <NotificationPanel feed={feed} demo />;
}
