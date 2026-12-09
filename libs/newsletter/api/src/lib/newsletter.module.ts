import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ImageModule } from '@wepublish/image/api';
import { PrismaModule } from '@wepublish/nest-modules';
import { SettingModule } from '@wepublish/settings/api';
import { NewsletterAdsService } from './newsletter-ads.service';
import { NewsletterCampaignResolver } from './newsletter-campaign.resolver';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { NewsletterRenderService } from './newsletter-render.service';
import { NewsletterWeatherService } from './newsletter-weather.service';

@Module({
  imports: [PrismaModule, ImageModule, SettingModule, ConfigModule],
  providers: [
    NewsletterAdsService,
    NewsletterCampaignResolver,
    NewsletterCampaignService,
    NewsletterMailchimpService,
    NewsletterRenderService,
    NewsletterWeatherService,
  ],
})
export class NewsletterModule {}
