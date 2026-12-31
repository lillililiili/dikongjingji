<script setup lang="ts">
import {ref} from 'vue'
import {ElMessage} from 'element-plus'
import {Plus} from '@element-plus/icons-vue'
import {http} from '@/core/http'
import {createMediaApi,mediaProblem} from '@/core/ops/media-api'
import {preview} from './society'

defineProps<{modelValue:string;label:string}>()
const emit=defineEmits<{'update:modelValue':[value:string];busy:[value:boolean]}>()
const picker=ref<HTMLInputElement>()
const busy=ref(false)
async function upload(){
  const input=picker.value
  const file=input?.files?.[0]
  if(!file||!input||busy.value)return
  input.value=''
  const problem=mediaProblem(file,'IMAGE')
  if(problem){ElMessage.error(problem);return}
  busy.value=true;emit('busy',true)
  try {
    const image=await createMediaApi(http).upload(file,file.name)
    emit('update:modelValue',image.url)
  } catch(e){ElMessage.error((e as Error).message)}
  finally {busy.value=false;emit('busy',false)}
}
</script>
<template>
  <div class="image-field">
    <input ref="picker" type="file" hidden accept="image/jpeg,image/png,image/webp" @change="upload"/>
    <button type="button" :aria-label="'上传'+label" :disabled="busy" @click="picker?.click()">
      <img v-if="modelValue" :src="preview(modelValue)" alt="" />
      <el-icon v-else :size="19"><Plus/></el-icon>
    </button>
    <div>
      <el-button link type="primary" :loading="busy" @click="picker?.click()">{{modelValue?'更换':'上传'}}{{label}}</el-button>
      <el-button v-if="modelValue" link :disabled="busy" @click="emit('update:modelValue','')">移除</el-button>
      <div class="note">建议方形，支持 JPG、PNG、WebP，最大 5 MB</div>
    </div>
  </div>
</template>
<style scoped>
.image-field{display:flex;align-items:center;gap:14px;line-height:1.6}
button:not(.el-button){border:1px dashed #b6c9e4;border-radius:8px;width:64px;height:64px;color:#758aaa;background:#f6f9ff;cursor:pointer;display:grid;place-items:center}
img{width:54px;height:54px;object-fit:contain}
.note{font-size:12px;color:#73819a;margin-top:5px}
</style>
