#include <cassert>
#include "../esp32/paw_bridge/resample.h"
int main() {
 paw_sample samples[200] = {};
 for (unsigned i=0;i<200;++i) for(unsigned a=0;a<6;++a) samples[i].raw[a]=(int16_t)(2*(int)i-200+(int)a);
 for(unsigned row=0;row<100;++row) for(unsigned a=0;a<6;++a)
  assert(paw_resample50to100_raw(samples,200,row,a)==98.0f+row+a);
 for(unsigned i=0;i<200;++i) for(unsigned a=0;a<6;++a) samples[i].raw[a]= (i&1)?32767:-32768;
 for(unsigned row=0;row<100;++row) {
  float expected=(row&1)?-0.5f:(((149+row/2)&1)?32767.0f:-32768.0f);
  assert(paw_resample50to100_raw(samples,200,row,0)==expected);
 }
}
