import {
  ArgsType,
  Field,
  Float,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { NewsletterCampaignStatus } from '@prisma/client';
import { Image } from '@wepublish/image/api';
import type { NewsletterDocument } from '@wepublish/newsletter/email';
import { GraphQLJSONObject } from 'graphql-type-json';

registerEnumType(NewsletterCampaignStatus, {
  name: 'NewsletterCampaignStatus',
});

@ObjectType()
export class NewsletterCampaign {
  @Field()
  id!: string;

  @Field()
  createdAt!: Date;

  @Field()
  modifiedAt!: Date;

  @Field()
  title!: string;

  @Field(() => GraphQLJSONObject)
  document!: NewsletterDocument;

  @Field(() => Int)
  blockCount!: number;

  @Field(() => NewsletterCampaignStatus)
  status!: NewsletterCampaignStatus;

  @Field({
    description:
      'A format new issues start from (createNewsletterCampaign templateId); never published.',
  })
  template!: boolean;

  @Field({ nullable: true })
  mailchimpCampaignId?: string;

  @Field(() => Int, { nullable: true })
  mailchimpCampaignWebId?: number;

  @Field({ nullable: true })
  mailchimpEditUrl?: string;

  @Field(() => [Image])
  images!: Image[];
}

@ObjectType()
export class NewsletterReport {
  @Field(() => Int)
  bytes!: number;

  @Field(() => [String])
  missingFooter!: string[];

  @Field(() => [String])
  missingArticles!: string[];
}

@ObjectType()
export class MailchimpDraft {
  @Field()
  id!: string;

  @Field(() => Int)
  webId!: number;

  @Field()
  title!: string;

  @Field()
  editUrl!: string;
}

@ObjectType()
export class NewsletterPublishResult {
  @Field(() => MailchimpDraft)
  campaign!: MailchimpDraft;

  @Field()
  created!: boolean;

  @Field(() => NewsletterReport)
  report!: NewsletterReport;
}

@ObjectType()
export class NewsletterMergeTag {
  @Field()
  tag!: string;

  @Field()
  label!: string;

  @Field()
  description!: string;

  @Field({ nullable: true })
  kind?: string;
}

@ObjectType()
export class NewsletterInterestCategory {
  @Field()
  title!: string;

  @Field(() => [String])
  groups!: string[];
}

@ObjectType()
export class NewsletterMergeFields {
  @Field(() => [NewsletterMergeTag])
  fields!: NewsletterMergeTag[];

  @Field(() => [NewsletterInterestCategory])
  interests!: NewsletterInterestCategory[];

  @Field({ nullable: true })
  error?: string;
}

@ArgsType()
export class CreateNewsletterCampaignArgs {
  @Field()
  title!: string;

  @Field(() => GraphQLJSONObject, { nullable: true })
  document?: Record<string, unknown>;

  @Field({
    nullable: true,
    description:
      "The template whose blocks the issue starts from, with the day's ads and Gemeinde news put in. Ignored when a document is given.",
  })
  templateId?: string;
}

@ArgsType()
export class CreateNewsletterTemplateArgs {
  @Field()
  title!: string;

  @Field({
    nullable: true,
    description:
      "An issue or template whose blocks the template copies, without the day's ads and Gemeinde texts.",
  })
  fromId?: string;
}

@ArgsType()
export class UpdateNewsletterCampaignArgs {
  @Field()
  id!: string;

  @Field({ nullable: true })
  title?: string;

  @Field(() => GraphQLJSONObject)
  document!: Record<string, unknown>;
}

@ObjectType({
  description:
    "MeteoSwiss' local forecast for Basel on one day (Quelle: MeteoSchweiz, CC BY 4.0).",
})
export class NewsletterWeather {
  @Field({ description: 'YYYY-MM-DD' })
  day!: string;

  @Field(() => Int, { description: "MeteoSwiss' daytime pictogram, 1–42." })
  symbol!: number;

  @Field(() => Float, { nullable: true })
  min?: number | null;

  @Field(() => Float, { nullable: true })
  max?: number | null;

  @Field(() => Float, { nullable: true, description: 'Precipitation in mm.' })
  precipitation?: number | null;

  @Field({ description: 'The forecast run, YYYYMMDDHHmm UTC.' })
  run!: string;
}

@ObjectType({ description: "An ad's call to action." })
export class NewsletterAdLink {
  @Field()
  label!: string;

  @Field()
  href!: string;
}

@ObjectType({
  description:
    "One booked ad, copied from the ad system; its picture is in Mailchimp's file manager.",
})
export class NewsletterAd {
  @Field({ nullable: true })
  bookingId?: string;

  @Field({ nullable: true })
  version?: string;

  @Field({ nullable: true, description: 'YYYY-MM-DD' })
  day?: string;

  @Field()
  label!: string;

  @Field()
  sponsor!: string;

  @Field({ nullable: true, description: '#rrggbb' })
  background?: string;

  @Field({ nullable: true })
  imageUrl?: string;

  @Field(() => Int, { nullable: true })
  imageWidth?: number;

  @Field(() => Int, { nullable: true })
  imageHeight?: number;

  @Field()
  alt!: string;

  @Field()
  credit!: string;

  @Field({ nullable: true })
  href?: string;

  @Field()
  title!: string;

  @Field(() => [String])
  text!: string[];

  @Field(() => NewsletterAdLink, { nullable: true })
  link?: NewsletterAdLink;

  @Field({
    nullable: true,
    description:
      'For the editor: why the place is empty or the picture missing.',
  })
  notice?: string;
}

@ObjectType()
export class NewsletterAds {
  @Field({ description: 'YYYY-MM-DD' })
  day!: string;

  @Field(() => [NewsletterAd], { description: 'In the order they run.' })
  ads!: NewsletterAd[];

  @Field(() => [String], {
    description: 'Ads left out, or pictures not copied, and why.',
  })
  errors!: string[];
}

@ObjectType({ description: "A picture in Mailchimp's file manager." })
export class NewsletterStoredImage {
  @Field()
  url!: string;

  @Field(() => Int, { nullable: true })
  width?: number;

  @Field(() => Int, { nullable: true })
  height?: number;
}

@ObjectType({
  description:
    "A Gemeinde's crest found in Mailchimp's file manager by its name.",
})
export class NewsletterCrest {
  @Field({ description: 'The name or slug it was asked for.' })
  name!: string;

  @Field()
  url!: string;

  @Field(() => Int, { nullable: true })
  width?: number;

  @Field(() => Int, { nullable: true })
  height?: number;
}
