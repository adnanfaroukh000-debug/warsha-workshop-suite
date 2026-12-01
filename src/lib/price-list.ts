import { translate as tr } from "@/lib/language";
import { piastresToDecimal } from "@/lib/money";
import { currentLanguage } from "@/lib/language";
import image1 from "@/assets/price-list/product-01.png.asset.json";
import image2 from "@/assets/price-list/product-02.png.asset.json";
import image3 from "@/assets/price-list/product-03.png.asset.json";
import image4 from "@/assets/price-list/product-04.png.asset.json";
import image5 from "@/assets/price-list/product-05.png.asset.json";
import image6 from "@/assets/price-list/product-06.png.asset.json";
import image7 from "@/assets/price-list/product-07.png.asset.json";
import image8 from "@/assets/price-list/product-08.png.asset.json";
import image9 from "@/assets/price-list/product-09.png.asset.json";
import image10 from "@/assets/price-list/product-10.png.asset.json";
import image11 from "@/assets/price-list/product-11.png.asset.json";
import image12 from "@/assets/price-list/product-12.png.asset.json";
import image13 from "@/assets/price-list/product-13.png.asset.json";
import image14 from "@/assets/price-list/product-14.png.asset.json";
import image15 from "@/assets/price-list/product-15.png.asset.json";
import image16 from "@/assets/price-list/product-16.png.asset.json";
import image17 from "@/assets/price-list/product-17.png.asset.json";
import image18 from "@/assets/price-list/product-18.png.asset.json";
import image19 from "@/assets/price-list/product-19.png.asset.json";
import image20 from "@/assets/price-list/product-20.png.asset.json";
import image21 from "@/assets/price-list/product-21.png.asset.json";
import image22 from "@/assets/price-list/product-22.png.asset.json";
import image23 from "@/assets/price-list/product-23.png.asset.json";
import image24 from "@/assets/price-list/product-24.png.asset.json";
import image25 from "@/assets/price-list/product-25.png.asset.json";
import image26 from "@/assets/price-list/product-26.png.asset.json";

/** Immutable source names and images; prices are authorized server data; company overrides are separate from inventory. */
export const PRICE_LIST = [
  { name: "Concertina Wall", imageUrl: image1.url },
  { name: "Pendant Lamp", imageUrl: image2.url },
  { name: "Exterior Gallery 3Pyramids 5Flat Boards", imageUrl: image3.url },
  { name: "Exterior Gallery 2 Pyramids 3 Flat Boards", imageUrl: image4.url },
  { name: "Exterior Gallery 1 Pyramids 2 Flat Boards", imageUrl: image5.url },
  { name: "Product Wall", imageUrl: image6.url },
  { name: "Interior Wall Enviroment (120 cm)", imageUrl: image7.url },
  { name: "Interior Wall Enviroment (90 cm)", imageUrl: image8.url },
  { name: "Navigation Bar", imageUrl: image9.url },
  { name: "Brand Wall w/Paint and logo (2,500)", imageUrl: image10.url },
  { name: "Reception Desk", imageUrl: image11.url },
  { name: "New Product Activation Unit", imageUrl: image12.url },
  { name: "Interior Poster HIGH 120*218", imageUrl: image13.url },
  { name: "Exterior Poster HIGH 180", imageUrl: image14.url },
  { name: "Interactive Screen", imageUrl: image15.url },
  { name: "Round Table", imageUrl: image16.url },
  { name: "Chair", imageUrl: image17.url },
  { name: "Rectangle Table", imageUrl: image18.url },
  { name: "IKEA Chair", imageUrl: image19.url },
  { name: "Sofa", imageUrl: image20.url },
  { name: "Arm Chair", imageUrl: image21.url },
  { name: "Coffee Table", imageUrl: image22.url },
  { name: "JCCE color bar installation", imageUrl: image23.url },
  { name: "JCCI color bar Installation", imageUrl: image24.url },
  { name: "cairoTransportation", imageUrl: image25.url },
  { name: "not cairo", imageUrl: image26.url },
] as const;

export function formatListPrice(piastres: number) {
  const amount = new Intl.NumberFormat("en-EG", {
    minimumFractionDigits: piastres % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(piastresToDecimal(piastres) as unknown as number);
  return currentLanguage() === "en" ? `EGP ${amount}` : `${amount} ج.م`;
}

export const formatOptionalListPrice = (
  p: number | null,
  unknown = tr("غير معروفة"),
) => (p === null ? unknown : formatListPrice(p));
