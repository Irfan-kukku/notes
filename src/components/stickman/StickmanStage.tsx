import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { StickmanPose } from '../../types';

interface AvatarActorProps {
  variant: 'safreena' | 'irfan';
  pose: StickmanPose;
}

const AVATAR_WIDTH = 112;
const AVATAR_HEIGHT = 88;

const AnimatedTypingDots: React.FC<{
  visible: boolean;
  accent: string;
}> = ({ visible, accent }) => {
  const firstDot = useSharedValue(0.35);
  const secondDot = useSharedValue(0.35);
  const thirdDot = useSharedValue(0.35);

  useEffect(() => {
    cancelAnimation(firstDot);
    cancelAnimation(secondDot);
    cancelAnimation(thirdDot);

    if (!visible) {
      firstDot.value = 0.35;
      secondDot.value = 0.35;
      thirdDot.value = 0.35;
      return;
    }

    firstDot.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 260 }),
        withTiming(0.35, { duration: 390 })
      ),
      -1,
      false
    );

    secondDot.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 130 }),
        withTiming(1, { duration: 260 }),
        withTiming(0.35, { duration: 260 })
      ),
      -1,
      false
    );

    thirdDot.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 260 }),
        withTiming(1, { duration: 260 }),
        withTiming(0.35, { duration: 130 })
      ),
      -1,
      false
    );
  }, [firstDot, secondDot, thirdDot, visible]);

  const firstStyle = useAnimatedStyle(() => ({
    opacity: firstDot.value,
    transform: [{ translateY: (1 - firstDot.value) * 2 }],
  }));

  const secondStyle = useAnimatedStyle(() => ({
    opacity: secondDot.value,
    transform: [{ translateY: (1 - secondDot.value) * 2 }],
  }));

  const thirdStyle = useAnimatedStyle(() => ({
    opacity: thirdDot.value,
    transform: [{ translateY: (1 - thirdDot.value) * 2 }],
  }));

  if (!visible) return null;

  return (
    <View style={styles.typingBubble}>
      <View style={styles.typingBubbleTail} />

      <Animated.View
        style={[styles.typingDot, { backgroundColor: accent }, firstStyle]}
      />
      <Animated.View
        style={[styles.typingDot, { backgroundColor: accent }, secondStyle]}
      />
      <Animated.View
        style={[styles.typingDot, { backgroundColor: accent }, thirdStyle]}
      />
    </View>
  );
};

const SafreenaAvatar: React.FC<{ pose: StickmanPose }> = ({ pose }) => {
  const isTyping = pose === 'typing';
  const isSelfie = pose === 'selfie';

  return (
    <Svg
      width={AVATAR_WIDTH}
      height={AVATAR_HEIGHT}
      viewBox="0 0 112 88"
      fill="none"
    >
      <Defs>
        <LinearGradient id="safreenaHijab" x1="24" y1="7" x2="83" y2="75">
          <Stop offset="0" stopColor="#E5A6B0" />
          <Stop offset="0.55" stopColor="#C88190" />
          <Stop offset="1" stopColor="#A95E70" />
        </LinearGradient>

        <LinearGradient id="safreenaTop" x1="32" y1="52" x2="71" y2="88">
          <Stop offset="0" stopColor="#FFFDFC" />
          <Stop offset="1" stopColor="#E8E0DC" />
        </LinearGradient>
      </Defs>

      <Ellipse
        cx="55"
        cy="84"
        rx="39"
        ry="3"
        fill="rgba(22,18,16,0.14)"
      />

      <Path
        d="M27 87C28 67 37 55 55 54C74 54 84 67 86 87H27Z"
        fill="url(#safreenaTop)"
        stroke="#C9BBB5"
        strokeWidth="1.2"
      />

      <Path
        d="M30 42C25 22 34 6 55 5C77 5 88 22 81 46L74 70C68 76 41 76 34 68L30 42Z"
        fill="url(#safreenaHijab)"
        stroke="#925466"
        strokeWidth="1.4"
      />

      <Path
        d="M38 25C42 15 49 11 58 11C68 12 75 19 76 30L71 49C67 57 61 61 54 61C44 60 37 52 36 41L38 25Z"
        fill="#F2C7AA"
        stroke="#B97862"
        strokeWidth="1.15"
      />

      <Path
        d="M39 27C43 19 48 15 56 14C66 14 72 20 75 28C65 23 52 22 39 27Z"
        fill="#E6D8CE"
      />

      <Path
        d="M30 42C33 58 39 67 49 72C38 72 31 68 27 61L30 42Z"
        fill="#B96D7D"
      />

      <Path
        d="M80 42C78 58 71 68 61 72C73 72 80 67 84 60L80 42Z"
        fill="#B96D7D"
      />

      <Path
        d="M38 34C47 31 54 31 59 34L57 43C50 45 43 44 39 40L38 34Z"
        fill="#211B1A"
        stroke="#A77B2B"
        strokeWidth="1.6"
      />

      <Path
        d="M60 34C67 31 73 32 77 35L75 41C71 45 64 45 59 42L60 34Z"
        fill="#211B1A"
        stroke="#A77B2B"
        strokeWidth="1.6"
      />

      <Path
        d="M57 36C58 35 59 35 61 36"
        stroke="#A77B2B"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      <Path
        d="M36 35L31 33"
        stroke="#A77B2B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      <Path
        d="M77 35L82 33"
        stroke="#A77B2B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {isTyping ? (
        <>
          <Path
            d="M48 50C52 53 58 53 62 49"
            stroke="#A74B52"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <Path
            d="M34 75C43 69 47 66 50 62"
            stroke="#F2C7AA"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <Circle
            cx="51"
            cy="61"
            r="4"
            fill="#F2C7AA"
            stroke="#B97862"
            strokeWidth="1"
          />
        </>
      ) : isSelfie ? (
        <>
          <Path
            d="M47 50C52 55 59 55 64 49"
            stroke="#A74B52"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <Path
            d="M77 73C87 65 89 52 87 43"
            stroke="#F2C7AA"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <Rect
            x="81"
            y="29"
            width="16"
            height="25"
            rx="4"
            fill="#24201F"
            stroke="#E6AE5C"
            strokeWidth="1.6"
          />
          <Circle cx="89" cy="34" r="2" fill="#E6AE5C" />
          <Path
            d="M99 29L103 25M100 35H106M99 41L103 45"
            stroke="#E6AE5C"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <Path
            d="M49 50C53 52 58 52 61 49"
            stroke="#A74B52"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <Path
            d="M34 75C41 72 45 69 48 65"
            stroke="#F2C7AA"
            strokeWidth="6"
            strokeLinecap="round"
          />
        </>
      )}

      <Path
        d="M41 80L34 87M70 80L78 87"
        stroke="#D5CAC5"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </Svg>
  );
};

const IrfanAvatar: React.FC<{ pose: StickmanPose }> = ({ pose }) => {
  const isTyping = pose === 'typing';
  const isSelfie = pose === 'selfie';

  return (
    <Svg
      width={AVATAR_WIDTH}
      height={AVATAR_HEIGHT}
      viewBox="0 0 112 88"
      fill="none"
    >
      <Defs>
        <LinearGradient id="irfanHair" x1="29" y1="4" x2="73" y2="34">
          <Stop offset="0" stopColor="#3B2925" />
          <Stop offset="1" stopColor="#160F0D" />
        </LinearGradient>

        <LinearGradient id="irfanTop" x1="26" y1="56" x2="75" y2="88">
          <Stop offset="0" stopColor="#EFEAE4" />
          <Stop offset="1" stopColor="#D8CFC7" />
        </LinearGradient>
      </Defs>

      <Ellipse
        cx="57"
        cy="84"
        rx="39"
        ry="3"
        fill="rgba(22,18,16,0.14)"
      />

      <Path
        d="M27 87C29 67 39 55 57 54C76 55 84 68 86 87H27Z"
        fill="url(#irfanTop)"
        stroke="#BDB3AB"
        strokeWidth="1.2"
      />

      <Path
        d="M36 25C37 13 45 7 57 7C70 7 79 16 78 30L76 43C73 54 66 61 56 61C45 60 37 51 36 40V25Z"
        fill="#EFC3A5"
        stroke="#B97862"
        strokeWidth="1.15"
      />

      <Path
        d="M34 27C29 19 36 9 44 10C45 3 57 1 63 7C69 3 80 10 77 17C84 20 80 31 75 34C72 25 67 23 62 22C57 26 52 26 48 21C45 26 41 28 34 27Z"
        fill="url(#irfanHair)"
        stroke="#160F0D"
        strokeWidth="1.2"
      />

      <Path
        d="M35 23C28 25 27 39 33 45"
        stroke="#F4F0EC"
        strokeWidth="6"
        strokeLinecap="round"
      />

      <Path
        d="M78 23C86 26 86 39 80 46"
        stroke="#F4F0EC"
        strokeWidth="6"
        strokeLinecap="round"
      />

      <Rect
        x="26"
        y="28"
        width="9"
        height="18"
        rx="4.5"
        fill="#E7E0DC"
        stroke="#BAB1AC"
        strokeWidth="1"
      />

      <Rect
        x="78"
        y="28"
        width="9"
        height="18"
        rx="4.5"
        fill="#E7E0DC"
        stroke="#BAB1AC"
        strokeWidth="1"
      />

      <Path
        d="M42 35C46 32 50 32 53 35"
        stroke="#4B302A"
        strokeWidth="1.7"
        strokeLinecap="round"
      />

      <Path
        d="M61 35C65 32 69 32 72 35"
        stroke="#4B302A"
        strokeWidth="1.7"
        strokeLinecap="round"
      />

      <Ellipse cx="48" cy="38" rx="1.5" ry="2" fill="#30201C" />
      <Ellipse cx="67" cy="38" rx="1.5" ry="2" fill="#30201C" />

      <Path
        d="M56 38L54 45H59"
        stroke="#C1846D"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {isTyping ? (
        <>
          <Path
            d="M47 49C52 55 62 55 67 48"
            stroke="#9E4F47"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <Path
            d="M35 76C44 70 49 67 51 62"
            stroke="#EFC3A5"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <Circle
            cx="52"
            cy="61"
            r="4"
            fill="#EFC3A5"
            stroke="#B97862"
            strokeWidth="1"
          />
        </>
      ) : isSelfie ? (
        <>
          <Path
            d="M47 49C52 55 62 55 67 48"
            stroke="#9E4F47"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <Path
            d="M78 74C88 66 89 53 87 43"
            stroke="#EFC3A5"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <Rect
            x="81"
            y="29"
            width="16"
            height="25"
            rx="4"
            fill="#24201F"
            stroke="#A3B58E"
            strokeWidth="1.6"
          />
          <Circle cx="89" cy="34" r="2" fill="#A3B58E" />
          <Path
            d="M99 29L103 25M100 35H106M99 41L103 45"
            stroke="#E6AE5C"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      ) : (
        <Path
          d="M48 49C53 53 61 53 66 48"
          stroke="#9E4F47"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}

      <Path
        d="M41 80L33 87M72 80L80 87"
        stroke="#CCC2BA"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </Svg>
  );
};

const AvatarActor: React.FC<AvatarActorProps> = ({ variant, pose }) => {
  const verticalOffset = useSharedValue(0);
  const rotation = useSharedValue(0);
  const scale = useSharedValue(1);

  const accent = variant === 'safreena' ? '#D8879A' : '#8DAEDA';

  useEffect(() => {
    cancelAnimation(verticalOffset);
    cancelAnimation(rotation);
    cancelAnimation(scale);

    if (pose === 'offline') {
      verticalOffset.value = withTiming(7, { duration: 300 });
      rotation.value = withTiming(0, { duration: 220 });
      scale.value = withTiming(0.94, { duration: 260 });
      return;
    }

    verticalOffset.value = withRepeat(
      withSequence(
        withTiming(-2, {
          duration: 1250,
          easing: Easing.inOut(Easing.sin),
        }),
        withTiming(1, {
          duration: 1250,
          easing: Easing.inOut(Easing.sin),
        })
      ),
      -1,
      true
    );

    if (pose === 'typing') {
      rotation.value = withRepeat(
        withSequence(
          withTiming(-1.2, { duration: 360 }),
          withTiming(1.2, { duration: 360 })
        ),
        -1,
        true
      );

      scale.value = withSpring(1.03, {
        damping: 12,
        stiffness: 150,
      });

      return;
    }

    if (pose === 'selfie') {
      rotation.value = withSequence(
        withTiming(-3, { duration: 160 }),
        withSpring(2, { damping: 8, stiffness: 180 }),
        withTiming(0, { duration: 260 })
      );

      scale.value = withSequence(
        withSpring(1.06, { damping: 9 }),
        withTiming(1, { duration: 260 })
      );

      return;
    }

    rotation.value = withRepeat(
      withSequence(
        withTiming(-0.6, { duration: 1400 }),
        withTiming(0.6, { duration: 1400 })
      ),
      -1,
      true
    );

    scale.value = withTiming(1, { duration: 240 });
  }, [pose, rotation, scale, verticalOffset]);

  const animatedAvatarStyle = useAnimatedStyle(() => ({
    opacity: pose === 'offline' ? 0.42 : 1,
    transform: [
      { translateY: verticalOffset.value },
      { rotate: `${rotation.value}deg` },
      { scale: scale.value },
    ],
  }));

  return (
    <View style={styles.actorSlot}>
      <AnimatedTypingDots visible={pose === 'typing'} accent={accent} />

      <Animated.View style={animatedAvatarStyle}>
        {variant === 'safreena' ? (
          <SafreenaAvatar pose={pose} />
        ) : (
          <IrfanAvatar pose={pose} />
        )}
      </Animated.View>

      <View
        style={[
          styles.presenceDot,
          {
            backgroundColor:
              pose === 'offline'
                ? '#918984'
                : pose === 'typing'
                  ? '#E6AE5C'
                  : '#A3B58E',
          },
        ]}
      />
    </View>
  );
};

export const StickmanStage: React.FC<{
  localPose: StickmanPose;
  peerPose: StickmanPose;
}> = ({ localPose, peerPose }) => {
  return (
    <View style={styles.stageRow} pointerEvents="none">
      <AvatarActor variant="safreena" pose={peerPose} />
      <AvatarActor variant="irfan" pose={localPose} />
    </View>
  );
};

const styles = StyleSheet.create({
  stageRow: {
    height: 106,
    zIndex: 20,
    marginBottom: -5,
    paddingHorizontal: 20,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  actorSlot: {
    width: AVATAR_WIDTH,
    height: 106,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  presenceDot: {
    position: 'absolute',
    right: 9,
    bottom: 8,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 2,
    borderColor: '#F5EBDD',
  },
  typingBubble: {
    position: 'absolute',
    top: 1,
    right: 3,
    zIndex: 5,
    minWidth: 42,
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: '#FFF9F2',
    borderWidth: 1,
    borderColor: '#D8CBC0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  typingBubbleTail: {
    position: 'absolute',
    right: 5,
    bottom: -4,
    width: 9,
    height: 9,
    backgroundColor: '#FFF9F2',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#D8CBC0',
    transform: [{ rotate: '45deg' }],
  },
  typingDot: {
    width: 5,
    height: 5,
    marginHorizontal: 1.5,
    borderRadius: 2.5,
  },
});
