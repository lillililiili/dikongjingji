<template>
  <view class="record-notice" data-testid="rental-record-notice">
    <text class="title">交接与归还确认</text>
    <text>按实际交接和归还时间起租、停租，已付租金和约定到期日不自动调整。</text>
    <text>请在租赁订单核对记录。有异议请及时点「提出异议」暂停确认。签收单经平台核验且无异议，商家提交满 24 小时后系统自动确认。</text>
  </view>
</template>

<style scoped>
.record-notice {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  margin-top: 20rpx;
  padding: 20rpx;
  border-radius: 16rpx;
  background: #fff6ed;
  color: #6f482a;
  font-size: 26rpx;
  line-height: 1.55;
}
.title { font-weight: 600; color: #793407; }
</style>
