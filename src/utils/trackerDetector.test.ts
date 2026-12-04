import { stripTrackers } from "./trackerDetector";

describe("stripTrackers", () => {
  it("removes a known tracker and names the service", () => {
    const r = stripTrackers('<p>Hi</p><img src="https://x.list-manage.com/track/open.php?u=1&id=2" width="1" height="1">');
    expect(r.html).toBe("<p>Hi</p>");
    expect(r.trackers).toEqual(["Mailchimp"]);
  });

  it("removes an unknown 1x1 pixel and names its host", () => {
    const r = stripTrackers('<img height=1 width=1 src="https://www.pixel.example.com/o.gif">');
    expect(r.html).toBe("");
    expect(r.trackers).toEqual(["pixel.example.com"]);
  });

  it("removes hidden and style-sized pixels", () => {
    expect(stripTrackers('<img src="https://a.example/p" style="display:none">').trackers).toEqual(["a.example"]);
    expect(stripTrackers('<img src="https://b.example/p" style="width:1px; height:1px;">').trackers).toEqual(["b.example"]);
  });

  it("keeps real images, inline images and wide spacers", () => {
    const html =
      '<img src="https://cdn.example.com/logo.png" width="120" height="40">' +
      '<img src="cid:abc" width="1" height="1">' +
      '<img src="https://cdn.example.com/spacer.gif" width="600" height="1">';
    const r = stripTrackers(html);
    expect(r.html).toBe(html);
    expect(r.trackers).toEqual([]);
  });

  it("leaves static spacer images alone", () => {
    const html = '<img src="https://cdn.example.com/img/spacer.gif" width="1" height="1">';
    expect(stripTrackers(html)).toEqual({ html, trackers: [] });
    // A spacer name with a per-recipient query is still a tracker.
    expect(stripTrackers('<img src="https://t.example.com/blank.gif?u=42" width="1" height="1">').trackers).toEqual(["t.example.com"]);
  });

  it("reports each tracker once", () => {
    const pixel = '<img src="https://t.yesware.com/t/1" width="1" height="1">';
    expect(stripTrackers(pixel + pixel).trackers).toEqual(["Yesware"]);
  });
});
