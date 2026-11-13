import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftRight, Boxes, PackageCheck } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { EmptyState, Panel } from "@/components/app/ui-bits";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/inventory")({
  head: () => pageHead("المخزون", "أرصدة الخامات والمنتجات الجاهزة وحركات المخزون مع حدود التنبيه."),
  component: InventoryPage,
});

function InventoryPage() {
  return (
    <AppShell
      title="المخزون"
      description="أرصدة الخامات والمنتج الجاهز. الكميات بوحدات صحيحة، وكل صرف يتطلب سبباً واضحاً."
    >
      <Tabs defaultValue="materials" dir="rtl">
        <TabsList className="mb-4">
          <TabsTrigger value="materials">الخامات</TabsTrigger>
          <TabsTrigger value="finished">المنتج الجاهز</TabsTrigger>
          <TabsTrigger value="movements">الحركات</TabsTrigger>
        </TabsList>
        <TabsContent value="materials">
          <Panel title="الخامات" description="الاسم، الوحدة، الرصيد، وحد التنبيه">
            <EmptyState
              icon={Boxes}
              title="لا توجد خامات بعد"
              description="إضافة الخامات واستلامها بتكلفة الشراء (للحسابات والمالك فقط) ستتاح بعد توصيل قاعدة البيانات."
            />
          </Panel>
        </TabsContent>
        <TabsContent value="finished">
          <Panel title="المنتج الجاهز" description="الكميات المتاحة للبيع من أوامر التشغيل المكتملة">
            <EmptyState
              icon={PackageCheck}
              title="لا يوجد منتج جاهز"
              description="تُضاف القطع هنا مرة واحدة عند إكمال أمر التشغيل."
            />
          </Panel>
        </TabsContent>
        <TabsContent value="movements">
          <Panel title="حركات المخزون" description="استلام، صرف، استهلاك إنتاج، إضافة منتج، بيع">
            <EmptyState
              icon={ArrowLeftRight}
              title="لا توجد حركات"
              description="كل حركة ستُسجّل بكميتها والرصيد بعدها ومن قام بها."
            />
          </Panel>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
