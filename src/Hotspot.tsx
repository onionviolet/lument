import type { ChoiceItem } from "./assessment";
import { imagePercent, type hotspotRegion } from "./formats";
import { DiagramImage } from "./ui";

export function HotspotImage({ image, point, region, place }: {
  image: NonNullable<ChoiceItem["image"]>;
  point: readonly string[];
  region?: ReturnType<typeof hotspotRegion>;
  place?: (point: [string, string]) => void;
}) {
  const [x, y] = point.map(imagePercent);
  return <DiagramImage value={image.src} alt={image.alt}
    markers={x === undefined || y === undefined ? [] : [{ x: x / 100, y: y / 100 }]}
    region={region}
    place={place && ((at) => place([String(Math.round(at.x * 1000) / 10), String(Math.round(at.y * 1000) / 10)]))}
  />;
}

export function HotspotAnswer({ item, response, change }: {
  item: ChoiceItem;
  response: string[];
  change?: (response: string[]) => void;
}) {
  return (
    <fieldset disabled={!change}>
      <legend>Select on the image or enter coordinates</legend>
      {item.image && <HotspotImage image={item.image} point={response} place={change} />}
      <div className="row wrap">
        {["% from left", "% from top"].map((label, index) => (
          <label key={label}>{label}
            <input inputMode="decimal" value={response[index] ?? ""} onChange={(event) => {
              const point = [response[0] ?? "", response[1] ?? ""];
              point[index] = event.target.value;
              change?.(point.some(Boolean) ? point : []);
            }} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
