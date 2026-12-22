import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';
import { PushSubscribeDto, PushUnsubscribeDto } from './dto/push.dto';
import { ReadNotificationsDto } from './dto/read.dto';
import type { ListQuery } from '../../common/list-query';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('notifications')
export class NotificationsController {
  constructor(
    private notificationsService: NotificationsService,
    private push: PushService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get current user notifications' })
  findAll(
    @CurrentUser() user: any,
    @Query() query: ListQuery & { unreadOnly?: boolean; show?: string },
  ) {
    return this.notificationsService.findAll(user.id, query);
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  markAsRead(@Param('id') id: string, @CurrentUser() user: any) {
    return this.notificationsService.markAsRead(id, user.id);
  }

  @Post('read')
  @ApiOperation({ summary: 'Mark several of my notifications as read' })
  markManyAsRead(
    @Body() body: ReadNotificationsDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.notificationsService.markManyAsRead(body.ids, user.id);
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  markAllAsRead(@CurrentUser() user: any) {
    return this.notificationsService.markAllAsRead(user.id);
  }

  /**
   * Web push for the office, the same machinery the storefront already uses.
   *
   * `PushService` was never portal-specific — it keys subscriptions on a user
   * id — so this is three routes rather than a second implementation. What the
   * office needs it for is different: a shop asking to buy, or asking for an
   * import, is time-sensitive in a way the bell alone does not convey when
   * nobody has the tab open.
   */
  @Get('push-key')
  @ApiOperation({
    summary:
      'The VAPID public key this browser needs to subscribe. Null when push ' +
      'is not configured, which the client reads as "do not offer alerts".',
  })
  pushKey() {
    return { data: { publicKey: this.push.publicKey() } };
  }

  @Post('push-subscriptions')
  @ApiOperation({ summary: 'Register this browser for alerts' })
  subscribe(
    @CurrentUser() user: { id: string },
    @Req() req: Request,
    @Body() body: PushSubscribeDto,
  ) {
    return this.push.subscribe(user.id, body, req.headers['user-agent']);
  }

  // Owner, 2026-10-16: a way to see alerts reach this phone. Any signed-in
  // office user, to their own devices only.
  @Post('push-test')
  @ApiOperation({ summary: "Send one test alert to the caller's own devices" })
  pushTest(
    @CurrentUser() user: { id: string },
    @Body() body: { title?: unknown; body?: unknown },
  ) {
    return this.push.sendTest(user.id, body ?? {}).then((data) => ({ data }));
  }

  @Delete('push-subscriptions')
  @ApiOperation({ summary: 'Stop alerts on this browser' })
  unsubscribe(
    @CurrentUser() user: { id: string },
    @Body() body: PushUnsubscribeDto,
  ) {
    return this.push.unsubscribe(user.id, body.endpoint);
  }
}
