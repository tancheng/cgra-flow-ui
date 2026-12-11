import { AppBar, Box, Button, Container, Toolbar, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import StatsTab from '../workspace/StatsTab';

function StatsPage() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
        color: 'text.primary',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <AppBar
        position="static"
        color="default"
        elevation={0}
        sx={{
          bgcolor: 'background.paper',
          borderBottom: '1px solid rgba(148, 163, 184, 0.2)'
        }}
      >
        <Toolbar sx={{ justifyContent: 'space-between' }}>
          <Typography
            variant="h6"
            component={RouterLink}
            to="/"
            sx={{
              fontWeight: 700,
              letterSpacing: 2,
              textTransform: 'uppercase',
              textDecoration: 'none',
              color: 'text.primary'
            }}
          >
            CGRA Flow
          </Typography>
          <Button
            component={RouterLink}
            to="/"
            size="small"
            variant="outlined"
            startIcon={<ArrowBackIcon />}
          >
            Back to Home
          </Button>
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ flex: 1, py: 2 }}>
        <StatsTab />
      </Container>
    </Box>
  );
}

export default StatsPage;
