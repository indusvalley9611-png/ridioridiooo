import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { homeHeroArtwork } from '@/components/common/homeHeroArtwork';

const slides = [
  { title: 'Share the journey.', subtitle: 'Find a ride between cities. Share seats and split travel costs.', icon: 'car-outline' as const },
  { title: 'Travel with confidence.', subtitle: 'Driver approval is required before publishing. Check the listed fare and ride details before booking.', icon: 'shield-checkmark-outline' as const },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const slide = slides[index];
  const finish = () => router.replace('/welcome');
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.brand}>
          <Svg width={36} height={28} viewBox="0 0 44 32"><Path d="M6 26 L17 6 Q19 3 22 8 L30 24 L38 6" fill="none" stroke="#087D72" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round"/></Svg>
          <Text style={styles.logo}>NEXORA <Text style={styles.accent}>RIDE</Text></Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Skip onboarding" onPress={finish} style={styles.skip}><Text style={styles.skipText}>Skip</Text></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={[styles.art, { height: Math.max(160, Math.min(300, height * 0.34)) }]}>
          {index === 0 ? <>
            <Image source={{ uri: homeHeroArtwork }} style={styles.photo} resizeMode="cover" accessible={false}/>
            <View style={styles.artTint}/>
            <View style={styles.artSymbol}><Ionicons name={slide.icon} size={48} color="#BDEEE6"/></View>
          </> : <View style={styles.trustArt}>
            <View style={styles.shield}><Ionicons name={slide.icon} size={66} color="#087D72"/></View>
            <View style={styles.artFacts}><View style={styles.fact}><Ionicons name="checkmark-circle" size={19} color="#BDEEE6"/><Text style={styles.factText}>Driver checks</Text></View><View style={styles.fact}><Ionicons name="checkmark-circle" size={19} color="#BDEEE6"/><Text style={styles.factText}>Clear seat fares</Text></View></View>
          </View>}
        </View>
        <Text style={styles.title}>{slide.title}</Text>
        <Text style={styles.subtitle}>{slide.subtitle}</Text>
        {index === 0 ? <Text style={styles.note}>India: zero platform fee</Text> : <Text style={styles.note}>Share your itinerary with someone you trust.</Text>}
      </ScrollView>
      <View style={styles.footer}>
        <View style={styles.progress}><Text style={styles.counter}>{index + 1} / 2</Text><View style={styles.dots}>{slides.map((_, i) => <View key={i} style={[styles.dot, i === index && styles.activeDot]}/>)}</View></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={index === 0 ? "Next" : "Get Started"} onPress={() => index === 0 ? setIndex(1) : finish()} style={styles.button}>
          <Text style={styles.buttonText}>{index === 0 ? 'Next' : 'Get Started'}</Text><Ionicons name="arrow-forward" size={20} color="#FFF"/>
        </TouchableOpacity>
        {index === 1 && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Previous onboarding page" onPress={() => setIndex(0)} style={styles.back}><Text style={styles.skipText}>Back</Text></TouchableOpacity>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
 safe:{flex:1,width:'100%',maxWidth:560,alignSelf:'center',backgroundColor:'#F7FAFA'},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:22,paddingVertical:12},
 brand:{flexDirection:'row',alignItems:'center',gap:6},logo:{color:'#102D40',fontWeight:'800',fontSize:17,letterSpacing:0.6},accent:{color:'#087D72'},
 skip:{minHeight:44,justifyContent:'center',paddingHorizontal:8},skipText:{color:'#48636C',fontWeight:'600',fontSize:14},
 body:{padding:22,gap:13,flexGrow:1,justifyContent:'center'},
 art:{borderRadius:24,overflow:'hidden',backgroundColor:'#0C2C40',justifyContent:'center',alignItems:'center',marginBottom:6},
 photo:{...StyleSheet.absoluteFill,width:'100%',height:'100%'},artTint:{...StyleSheet.absoluteFill,backgroundColor:'rgba(12,44,64,0.25)'},
 artSymbol:{width:84,height:84,borderRadius:42,backgroundColor:'rgba(12,44,64,0.8)',alignItems:'center',justifyContent:'center'},
 trustArt:{alignItems:'center',gap:17},shield:{width:100,height:100,borderRadius:50,backgroundColor:'#D7F2ED',alignItems:'center',justifyContent:'center'},
 artFacts:{gap:8},fact:{flexDirection:'row',alignItems:'center',gap:8},factText:{fontSize:14,color:'#FFF',fontWeight:'600'},
 title:{fontSize:29,lineHeight:35,fontWeight:'800',color:'#102D40',letterSpacing:-0.6},
 subtitle:{fontSize:16,lineHeight:24,color:'#405C65'},note:{fontSize:13,lineHeight:19,color:'#07675F',fontWeight:'600'},
 footer:{paddingHorizontal:22,paddingBottom:16,gap:10},progress:{alignItems:'center',gap:7},counter:{fontSize:12,color:'#48636C'},
 dots:{flexDirection:'row',gap:6},dot:{width:8,height:8,borderRadius:4,backgroundColor:'#CAD9DB'},activeDot:{width:27,backgroundColor:'#087D72'},
 button:{minHeight:52,borderRadius:15,backgroundColor:'#00665E',flexDirection:'row',justifyContent:'center',alignItems:'center',gap:10},buttonText:{fontSize:17,fontWeight:'700',color:'#FFF'},back:{alignItems:'center',minHeight:44,justifyContent:'center'},
});
