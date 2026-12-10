import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ImageModule } from '@wepublish/image/api';
import { PrismaModule } from '@wepublish/nest-modules';
import { SettingModule } from '@wepublish/settings/api';
import { NewsletterAdsPreviewController } from './newsletter-ads-preview.controller';
import { NewsletterAdsService } from './newsletter-ads.service';
import { NewsletterCampaignResolver } from './newsletter-campaign.resolver';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import { NewsletterCommunityService } from './newsletter-community.service';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { NewsletterRenderService } from './newsletter-render.service';
import { NewsletterWeatherService } from './newsletter-weather.service';

@Module({
  imports: [PrismaModule, ImageModule, SettingModule, ConfigModule],
  controllers: [NewsletterAdsPreviewController],
  providers: [
    NewsletterAdsService,
    NewsletterCampaignResolver,
    NewsletterCampaignService,
    NewsletterCommunityService,
    NewsletterMailchimpService,
    NewsletterRenderService,
    NewsletterWeatherService,
  ],
})
export class NewsletterModule {}
