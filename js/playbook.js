// The savings playbook: well-known ways to lower an AWS bill, matched against cost lines.
// Every saving here is a rough range for planning, not a quote. The page says so, and
// the assistant is told to say so.

/**
 * Names the service families the rules match on.
 */
export class ServiceNames {
  /**
   * Product codes (Cost and Usage Reports) and Cost Explorer names, mapped to a family
   * and a readable name.
   */
  static KNOWN = {
    amazonec2: ["ec2", "EC2"],
    "ec2-instances": ["ec2", "EC2 instances"],
    "ec2-other": ["ec2_other", "EC2 other (EBS, NAT, IP addresses)"],
    "ec2-elb": ["elb", "Elastic Load Balancing"],
    awselb: ["elb", "Elastic Load Balancing"],
    amazonrds: ["rds", "RDS"],
    "relational database service": ["rds", "RDS"],
    amazons3: ["s3", "S3"],
    s3: ["s3", "S3"],
    "simple storage service": ["s3", "S3"],
    amazoncloudwatch: ["cloudwatch", "CloudWatch"],
    cloudwatch: ["cloudwatch", "CloudWatch"],
    awsdatatransfer: ["data_transfer", "Data transfer"],
    "data transfer": ["data_transfer", "Data transfer"],
    amazondynamodb: ["dynamodb", "DynamoDB"],
    dynamodb: ["dynamodb", "DynamoDB"],
    amazonvpc: ["vpc", "VPC"],
    "virtual private cloud": ["vpc", "VPC"],
    vpc: ["vpc", "VPC"],
    awslambda: ["lambda", "Lambda"],
    lambda: ["lambda", "Lambda"],
    amazoncloudfront: ["cloudfront", "CloudFront"],
    cloudfront: ["cloudfront", "CloudFront"],
  };

  /**
   * Find a service's family and readable name.
   *
   * :param service: The service as the export names it.
   * :return: {family, name}.
   */
  static lookup(service) {
    const known = ServiceNames.KNOWN[String(service).trim().toLowerCase()];
    if (known) {
      return {family: known[0], name: known[1]};
    }
    return {family: "other", name: String(service).trim() || "Other"};
  }
}

/**
 * The rules and the matching.
 */
export class Playbook {
  /**
   * Each rule: what it looks for, what to do, and a rough share of the matched cost it
   * might save. usage is matched against the usage type; serviceLevel lets a rule match
   * a whole service when the export has no usage types (Cost Explorer).
   */
  static RULES = [
    {
      id: "nat_gateway_data",
      title: "Route S3 and DynamoDB traffic around the NAT gateway",
      families: ["ec2", "ec2_other", "vpc"],
      usage: /NatGateway-Bytes/i,
      serviceLevel: [],
      low: 0.1,
      high: 0.5,
      why: "NAT gateways charge for every gigabyte they process. Traffic to S3 and DynamoDB can go through free gateway endpoints instead.",
      steps: ["Add VPC gateway endpoints for S3 and DynamoDB", "Check which workloads send the most bytes through the NAT gateway", "Keep NAT gateways in the same Availability Zone as their traffic"],
    },
    {
      id: "ebs_gp2_to_gp3",
      title: "Move gp2 volumes to gp3",
      families: ["ec2", "ec2_other"],
      usage: /VolumeUsage\.gp2$/i,
      serviceLevel: [],
      low: 0.15,
      high: 0.2,
      why: "gp3 storage costs about 20% less per GB than gp2 and lets you set IOPS separately.",
      steps: ["List gp2 volumes", "Modify each volume to gp3 in place, with no downtime", "Check that IOPS and throughput still meet the workload"],
    },
    {
      id: "ebs_snapshots",
      title: "Clean up old EBS snapshots",
      families: ["ec2", "ec2_other"],
      usage: /SnapshotUsage/i,
      serviceLevel: [],
      low: 0.2,
      high: 0.5,
      why: "Snapshots pile up when no retention rule deletes them.",
      steps: ["Find snapshots of deleted volumes and old AMIs", "Set retention with Data Lifecycle Manager or AWS Backup", "Consider the snapshot archive tier for long-term copies"],
    },
    {
      id: "ec2_commitments",
      title: "Cover steady EC2 use with Savings Plans, and right-size",
      families: ["ec2"],
      usage: /BoxUsage/i,
      serviceLevel: ["ec2"],
      low: 0.1,
      high: 0.3,
      why: "On-demand instances that run all month cost more than the same use under a Savings Plan.",
      steps: ["Check Compute Optimizer for oversized instances", "Look at Graviton instance types where the software supports Arm", "Buy a Compute Savings Plan only for the use that stays steady"],
    },
    {
      id: "rds_instances",
      title: "Right-size RDS and reserve steady databases",
      families: ["rds"],
      usage: /InstanceUsage/i,
      serviceLevel: ["rds"],
      low: 0.1,
      high: 0.3,
      why: "Databases often run on a larger class than they need, all month, on demand.",
      steps: ["Check CPU and memory use over a month", "Stop or remove idle development databases", "Reserve the instances that stay steady"],
    },
    {
      id: "cloudwatch_logs",
      title: "Set log retention and cut noisy logs",
      families: ["cloudwatch"],
      usage: /(TimedStorage-ByteHrs|DataProcessing-Bytes)/i,
      serviceLevel: ["cloudwatch"],
      low: 0.1,
      high: 0.4,
      why: "Log groups keep data forever unless a retention period is set, and verbose logging costs at ingestion.",
      steps: ["Set a retention period on every log group", "Lower debug logging in production", "Send long-term logs to S3 if you must keep them"],
    },
    {
      id: "s3_storage_classes",
      title: "Use S3 lifecycle rules or Intelligent-Tiering",
      families: ["s3"],
      usage: /TimedStorage-ByteHrs/i,
      serviceLevel: ["s3"],
      low: 0.1,
      high: 0.4,
      why: "Data that is rarely read costs less in infrequent-access or archive classes.",
      steps: ["Check S3 Storage Lens for buckets with old, unread data", "Add lifecycle rules to move or expire it", "Use Intelligent-Tiering where access is hard to predict"],
    },
    {
      id: "data_transfer_out",
      title: "Serve public traffic through CloudFront",
      families: ["ec2", "data_transfer", "s3"],
      usage: /DataTransfer-Out-Bytes/i,
      serviceLevel: ["data_transfer"],
      low: 0,
      high: 0.3,
      why: "Data sent from AWS to the internet costs per GB; CloudFront often costs less for the same traffic and caches repeat requests.",
      steps: ["Find which service sends the traffic", "Put CloudFront in front of public files and APIs", "Compress responses"],
    },
    {
      id: "idle_public_ips",
      title: "Release idle public IPv4 addresses",
      families: ["ec2", "ec2_other", "vpc"],
      usage: /(IdleAddress|PublicIPv4)/i,
      serviceLevel: ["vpc"],
      low: 0.2,
      high: 1,
      why: "AWS charges for every public IPv4 address, in use or idle.",
      steps: ["Release Elastic IPs attached to nothing", "Use private subnets with a load balancer or IPv6 where you can"],
    },
    {
      id: "dynamodb_capacity",
      title: "Check DynamoDB capacity mode",
      families: ["dynamodb"],
      usage: /(RequestUnits|PayPerRequest)/i,
      serviceLevel: ["dynamodb"],
      low: 0,
      high: 0.4,
      why: "Steady, predictable tables can cost less on provisioned capacity with auto scaling than on demand.",
      steps: ["Look at a month of read and write use per table", "Move only steady tables to provisioned capacity with auto scaling"],
    },
  ];

  /**
   * The ids of all rules, for the actions' input schemas.
   *
   * :return: A list of rule ids.
   */
  static ruleIds() {
    return Playbook.RULES.map(Playbook.ruleId);
  }

  /**
   * :param rule: A rule.
   * :return: Its id.
   */
  static ruleId(rule) {
    return rule.id;
  }

  /**
   * Find a rule by id.
   *
   * :param id: The rule id.
   * :return: The rule, or undefined.
   */
  static rule(id) {
    return Playbook.RULES.find(function byId(rule) {
      return rule.id === id;
    });
  }

  /**
   * Tell whether a rule matches one cost line.
   *
   * :param rule: A rule.
   * :param line: A cost line with service and usageType.
   * :return: True when it matches.
   */
  static matches(rule, line) {
    const family = ServiceNames.lookup(line.service).family;
    if (line.usageType) {
      return rule.families.includes(family) && rule.usage.test(line.usageType);
    }
    return rule.serviceLevel.includes(family);
  }

  /**
   * Match every rule against one month's cost lines.
   *
   * :param lines: The month's cost lines.
   * :return: The matches, largest possible saving first. Each has the rule's id, title,
   *   why, steps, the matched cost and a rough monthly saving range.
   */
  static findSavings(lines) {
    const found = [];
    for (const rule of Playbook.RULES) {
      let matched = 0;
      const services = new Set();
      for (const line of lines) {
        if (Playbook.matches(rule, line)) {
          matched += line.cost;
          services.add(ServiceNames.lookup(line.service).name);
        }
      }
      if (matched > 0) {
        found.push({
          ruleId: rule.id,
          title: rule.title,
          services: [...services].sort(),
          matchedMonthlyCost: Playbook.round(matched),
          roughMonthlySavingLow: Playbook.round(matched * rule.low),
          roughMonthlySavingHigh: Playbook.round(matched * rule.high),
          why: rule.why,
          steps: rule.steps,
        });
      }
    }
    found.sort(function bySaving(a, b) {
      return b.roughMonthlySavingHigh - a.roughMonthlySavingHigh;
    });
    return found;
  }

  /**
   * :param value: An amount.
   * :return: The amount rounded to cents.
   */
  static round(value) {
    return Math.round(Number((value * 100).toFixed(6))) / 100;
  }
}
