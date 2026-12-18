// Checks the bill parser and the savings playbook on small hand-made files.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { BillParser } from "../js/bill-parser.js";
import { Playbook, ServiceNames } from "../js/playbook.js";

test("reads a Cost and Usage Report 2.0 export", function cur2() {
  const text = [
    "identity_line_item_id,line_item_usage_start_date,line_item_product_code,line_item_usage_type,line_item_unblended_cost",
    "a1,2026-11-01T00:00:00Z,AmazonEC2,USE1-EBS:VolumeUsage.gp2,10.5",
    "a2,2026-11-02T00:00:00Z,AmazonEC2,USE1-EBS:VolumeUsage.gp2,9.5",
    "a3,2026-11-02T00:00:00Z,AmazonS3,USE1-TimedStorage-ByteHrs,4",
  ].join("\n");
  const parsed = BillParser.parse(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.format, "Cost and Usage Report 2.0");
  assert.equal(parsed.lines.length, 3);
  assert.deepEqual(parsed.lines[0], {month: "2026-11", service: "AmazonEC2", usageType: "USE1-EBS:VolumeUsage.gp2", cost: 10.5});
  const ideas = Playbook.findSavings(parsed.lines);
  const gp3 = ideas.find(function byId(idea) {
    return idea.ruleId === "ebs_gp2_to_gp3";
  });
  assert.equal(gp3.matchedMonthlyCost, 20);
  assert.equal(gp3.roughMonthlySavingLow, 3);
  assert.equal(gp3.roughMonthlySavingHigh, 4);
});

test("reads a legacy Cost and Usage Report export with quoted cells", function curLegacy() {
  const text = [
    "\uFEFFidentity/LineItemId,lineItem/UsageStartDate,lineItem/ProductCode,lineItem/UsageType,lineItem/LineItemDescription,lineItem/UnblendedCost",
    "x,2026-10-03T00:00:00Z,AmazonEC2,USE1-NatGateway-Bytes,\"$0.045 per GB, \"\"processed\"\"\",12.25",
    "y,2026-10-03T00:00:00Z,AmazonVPC,USE1-PublicIPv4:IdleAddress,\"$0.005 per hour\",3.6",
  ].join("\r\n");
  const parsed = BillParser.parse(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.format, "legacy Cost and Usage Report");
  assert.equal(parsed.lines[0].cost, 12.25);
  assert.equal(parsed.lines[1].usageType, "USE1-PublicIPv4:IdleAddress");
  const ids = Playbook.findSavings(parsed.lines).map(function id(idea) {
    return idea.ruleId;
  });
  assert.deepEqual(ids.sort(), ["idle_public_ips", "nat_gateway_data"]);
});

test("reads a Cost Explorer CSV download", function costExplorer() {
  const text = [
    "Service,EC2-Instances($),Relational Database Service($),S3($),Total costs($)",
    "Service total,300,120,30,450",
    "2026-10-01,140,60,14,214",
    "2026-11-01,160,60,16,236",
  ].join("\n");
  const parsed = BillParser.parse(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.format, "Cost Explorer CSV download");
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.lines.length, 6);
  assert.deepEqual(parsed.lines[3], {month: "2026-11", service: "EC2-Instances", usageType: "", cost: 160});
  assert.equal(ServiceNames.lookup("Relational Database Service").family, "rds");
  const november = parsed.lines.filter(function inNovember(line) {
    return line.month === "2026-11";
  });
  const ids = Playbook.findSavings(november).map(function id(idea) {
    return idea.ruleId;
  });
  assert.deepEqual(ids.sort(), ["ec2_commitments", "rds_instances", "s3_storage_classes"]);
});

test("reads a simple monthly table with money signs", function simple() {
  const parsed = BillParser.parse("month,service,usage type,cost (usd)\n2026-09,Lambda,,\"$1,234.50\"\n2026-09,Credits,,(10.00)\n");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.format, "simple monthly table");
  assert.equal(parsed.lines[0].cost, 1234.5);
  assert.equal(parsed.lines[1].cost, -10);
});

test("refuses empty and unknown files with a reason", function refusals() {
  assert.deepEqual(BillParser.parse(""), {ok: false, reason: "The file is empty."});
  const unknown = BillParser.parse("a,b\n1,2\n");
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /not a format the site reads/);
  const noCosts = BillParser.parse("Month,Service,Cost\nlater,EC2,abc\n");
  assert.equal(noCosts.ok, false);
  assert.match(noCosts.reason, /no row had a month and a cost/);
});

test("every rule id is unique and has steps", function rules() {
  const ids = Playbook.ruleIds();
  assert.equal(new Set(ids).size, ids.length);
  for (const rule of Playbook.RULES) {
    assert.ok(rule.steps.length > 0, rule.id);
    assert.ok(rule.low >= 0 && rule.high <= 1 && rule.low <= rule.high, rule.id);
  }
});
