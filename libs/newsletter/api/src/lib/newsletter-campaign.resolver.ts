import {
  BadGatewayException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import {
  Args,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { Feature } from '@wepublish/features/api';
import { Image, ImageDataloaderService } from '@wepublish/image/api';
import { imagesIn } from '@wepublish/newsletter/email';
import {
  CanCreateNewsletterCampaign,
  CanDeleteNewsletterCampaign,
  CanGetNewsletterCampaigns,
  CanPublishNewsletterCampaign,
  CanUpdateNewsletterCampaign,
} from '@wepublish/permissions';
import { Permissions } from '@wepublish/permissions/api';
import {
  CreateNewsletterCampaignArgs,
  NewsletterAds,
  NewsletterCampaign,
  NewsletterMergeFields,
  NewsletterPublishResult,
  NewsletterReport,
  NewsletterStoredImage,
  NewsletterWeather,
  UpdateNewsletterCampaignArgs,
} from './newsletter-campaign.model';
import {
  AdsUnavailableError,
  NewsletterAdsService,
} from './newsletter-ads.service';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { NewsletterWeatherService } from './newsletter-weather.service';

@Feature('newsletter-editor')
@Resolver(() => NewsletterCampaign)
export class NewsletterCampaignResolver {
  constructor(
    private campaigns: NewsletterCampaignService,
    private mailchimp: NewsletterMailchimpService,
    private imageLoader: ImageDataloaderService,
    private weather: NewsletterWeatherService,
    private ads: NewsletterAdsService
  ) {}

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => [NewsletterCampaign])
  newsletterCampaigns(
    @Args('includeArchived', { defaultValue: false }) includeArchived: boolean
  ) {
    return this.campaigns.list(includeArchived);
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => NewsletterCampaign)
  newsletterCampaign(@Args('id') id: string) {
    return this.campaigns.get(id);
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => String, {
    description: 'The stored issue rendered as the HTML Mailchimp receives.',
  })
  newsletterCampaignPreview(@Args('id') id: string) {
    return this.campaigns.preview(id);
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => NewsletterReport)
  newsletterCampaignReport(@Args('id') id: string) {
    return this.campaigns.report(id);
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => NewsletterMergeFields)
  newsletterMergeFields() {
    return this.mailchimp.mergeFields();
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => NewsletterWeather, {
    nullable: true,
    description:
      "Basel's forecast for the day (YYYY-MM-DD), for the weather logo; null when MeteoSwiss has none.",
  })
  newsletterWeather(@Args('day') day: string) {
    return this.weather.forecast(day);
  }

  @Permissions(CanGetNewsletterCampaigns)
  @Query(() => Boolean, {
    description: 'Whether an ad system is set up (NEWSLETTER_ADS_URL).',
  })
  newsletterAdsConfigured() {
    return this.ads.configured();
  }

  // Mutations, not queries: loading copies the pictures into Mailchimp.
  @Permissions(CanUpdateNewsletterCampaign)
  @Mutation(() => NewsletterAds, {
    description:
      "The ads booked for the day (YYYY-MM-DD), in their order, pictures copied into Mailchimp's file manager.",
  })
  async loadNewsletterAds(@Args('day') day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      throw new BadRequestException('Der Tag muss als JJJJ-MM-TT kommen.');
    }

    try {
      return { day, ...(await this.ads.load(day)) };
    } catch (cause) {
      if (cause instanceof AdsUnavailableError) {
        throw new BadGatewayException(cause.message);
      }

      throw cause;
    }
  }

  @Permissions(CanUpdateNewsletterCampaign)
  @Mutation(() => NewsletterStoredImage, {
    description:
      "Copies a picture (https, PNG/JPEG/GIF) into Mailchimp's file manager, for an ad filled in by hand.",
  })
  async importNewsletterAdImage(@Args('url') url: string) {
    try {
      return await this.ads.importImage(url);
    } catch (cause) {
      if (cause instanceof HttpException) {
        throw cause;
      }

      throw new BadRequestException(
        cause instanceof Error ? cause.message : String(cause)
      );
    }
  }

  @Permissions(CanCreateNewsletterCampaign)
  @Mutation(() => NewsletterCampaign)
  createNewsletterCampaign(
    @Args() { title, document }: CreateNewsletterCampaignArgs
  ) {
    return this.campaigns.create(title, document);
  }

  @Permissions(CanCreateNewsletterCampaign)
  @Mutation(() => NewsletterCampaign, {
    description:
      "A new campaign with the given one's document. The Mailchimp draft is not copied.",
  })
  duplicateNewsletterCampaign(@Args('id') id: string) {
    return this.campaigns.duplicate(id);
  }

  @Permissions(CanUpdateNewsletterCampaign)
  @Mutation(() => NewsletterCampaign)
  updateNewsletterCampaign(
    @Args() { id, title, document }: UpdateNewsletterCampaignArgs
  ) {
    return this.campaigns.update(id, title, document);
  }

  @Permissions(CanDeleteNewsletterCampaign)
  @Mutation(() => NewsletterCampaign, {
    description:
      'Hides the campaign from the default list. Campaigns are never deleted.',
  })
  archiveNewsletterCampaign(@Args('id') id: string) {
    return this.campaigns.archive(id);
  }

  @Permissions(CanDeleteNewsletterCampaign)
  @Mutation(() => NewsletterCampaign)
  unarchiveNewsletterCampaign(@Args('id') id: string) {
    return this.campaigns.unarchive(id);
  }

  @Permissions(CanPublishNewsletterCampaign)
  @Mutation(() => NewsletterPublishResult)
  publishNewsletterCampaign(@Args('id') id: string) {
    return this.campaigns.publish(id);
  }

  @ResolveField(() => [Image])
  async images(@Parent() { document }: NewsletterCampaign) {
    const images = await this.imageLoader.loadMany(
      imagesIn(document).map(({ id }) => id)
    );

    return images.filter(image => image && !(image instanceof Error));
  }
}
