import logo from "@/assets/price-list/source-logo.png.asset.json";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";

export function PriceListDocument() {
  return (
    <article className="price-list-document" dir="ltr" aria-label="Final Jotun">
      <div className="price-list-heading">
        <img src={logo.url} alt="4 IN PACK" width="60" height="84" />
        <div>
          <h2>Final Jotun</h2>
          <p>New · Printed 11/13/2026, 8:10:58 PM</p>
        </div>
      </div>
      {[PRICE_LIST.slice(0, 11), PRICE_LIST.slice(11)].map((rows, page) => (
        <table key={page} className="price-list-table">
          <caption className="sr-only">Final Jotun — {page + 1}</caption>
          <colgroup><col className="price-list-image-col" /><col /><col className="price-list-price-col" /></colgroup>
          <thead><tr><th scope="col">Image</th><th scope="col">Product Name</th><th scope="col">Price</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <td><img src={row.imageUrl} alt={row.name} width="56" height="56" /></td>
                <th scope="row">{row.name}</th>
                <td className="price-list-amount"><bdi dir="ltr">{formatListPrice(row.pricePiastres)}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <footer className="price-list-footer">
        <p>4 Pack Trading</p>
        <p>27 st. Mohamed Sakr Khafaga — Nasr city, Cairo — EGYPT</p>
      </footer>
    </article>
  );
}